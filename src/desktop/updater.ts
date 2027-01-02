// Slick self-updater. A download is installed only after attestation.ts has
// verified its build provenance.

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { app, BrowserWindow, dialog, shell } from 'electron';
import { stageAppImage, swapAppImage } from './appImageUpdate.js';
import { AttestationError, sha256File, verifyBundle } from './attestation.js';
import { savedIconPath, SET_ICON_JXA } from './bundleIcon.ts';
import { iconPrint, ownsBundleIcon } from './bundleIconState.ts';
import { broadcast } from './bridge.js';
import type { UpdateStatus } from '../app/updateStatus.ts';
import { type ChangelogRelease, cutChangelog, parseChangelog } from '../shared/changelog.ts';
import { readCodeState, readShell } from './codeBoot.ts';
import { installCodePack } from './codePack.ts';
import { settingsDir } from './paths.js';

const PLATFORM = process.platform === 'darwin' ? 'darwin' : process.platform === 'win32' ? 'win32' : 'linux';
const MAC = PLATFORM === 'darwin';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const REPO = '3kh0/slick';
export const RELEASES_URL = `https://github.com/${REPO}/releases`;

type Asset = { name?: string; browser_download_url?: string; size?: number };
type Release = { tag_name?: string; html_url?: string; assets?: Asset[] };
type State = { lastCheckedAt?: number };
type Progress = {
  title?: string;
  percent?: number;
  detail?: string;
  indeterminate?: boolean;
};

export function fmtBytes(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  if (i < units.length - 1 && (i === 0 ? Math.round(v) : Number(v.toFixed(1))) >= 1024) {
    v /= 1024;
    i += 1;
  }
  return `${i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function fmtEta(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '--';
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Releases are tagged `v<build>`; anything else is not an update we can compare. */
function releaseBuild(release: Release | null): number {
  const match = /^v([1-9]\d*)$/.exec(String(release?.tag_name ?? '').trim());
  return match ? Number.parseInt(match[1], 10) : 0;
}

/** The directory an update replaces: the .app bundle, or the unpacked app dir. */
function installRoot(): string {
  return MAC ? path.resolve(process.execPath, '..', '..', '..') : path.dirname(process.execPath);
}

/** A package manager owns this copy, so Slick must not update any of it. */
function managedInstall(): string {
  if (PLATFORM !== 'linux') return '';
  if (process.env.FLATPAK_ID || fs.existsSync('/.flatpak-info')) {
    return 'This copy of Slick is a Flatpak, so it is updated through Flatpak.';
  }
  if (installRoot() === '/opt/Slick') {
    return 'This copy of Slick is a system package. Update it with your package manager or download a new package from the release page.';
  }
  if (process.execPath.startsWith('/nix/store/')) {
    return 'This copy of Slick comes from Nix, so it is updated through Nix.';
  }
  return '';
}

/**
 * Why Slick cannot replace itself here, or '' when it can. Flatpak's /app is
 * read-only, and an unwritable install dir would fail the swap after download.
 */
function selfUpdateBlocker(): string {
  const managed = managedInstall();
  if (managed) return managed;
  if (PLATFORM === 'linux') {
    if (process.env.APPIMAGE) {
      try {
        fs.accessSync(path.dirname(process.env.APPIMAGE), fs.constants.W_OK);
        fs.accessSync(process.env.APPIMAGE, fs.constants.W_OK);
        return '';
      } catch {
        return `Slick cannot replace ${process.env.APPIMAGE}. Move the AppImage to a writable directory to enable self-updates.`;
      }
    }
  }
  try {
    fs.accessSync(path.dirname(installRoot()), fs.constants.W_OK);
    fs.accessSync(installRoot(), fs.constants.W_OK);
    return '';
  } catch {
    return `Slick cannot write to ${installRoot()}, so it cannot update itself there.`;
  }
}

/** PowerShell single-quoted literal. */
function psq(s: string): string {
  return `'${String(s).replace(/'/g, "''")}'`;
}

export type UpdateResult =
  | { state: 'unsupported'; message: string }
  | { state: 'error'; message: string }
  | { state: 'latest'; message: string }
  | { state: 'available'; latestBuild: number; message: string };

export type Updater = ReturnType<typeof createUpdater>;

export function createUpdater({ version, build, resources }: { version: string; build: number; resources?: string }) {
  const ua = `Slick/${version}`;
  const appShell = resources ? readShell(resources) : null;

  const statePath = () => path.join(settingsDir(), 'update-check.json');

  function readState(): State {
    try {
      return JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    } catch {
      return {};
    }
  }

  function writeState(state: State): void {
    try {
      const file = statePath();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
    } catch {}
  }

  async function fetchJson(
    url: string,
    opts: { maxBytes?: number; timeout?: number; notFoundMessage?: string } = {},
  ): Promise<any> {
    return JSON.parse(await fetchText(url, opts));
  }

  function fetchText(
    url: string,
    opts: { maxBytes?: number; timeout?: number; notFoundMessage?: string } = {},
  ): Promise<string> {
    const maxBytes = opts.maxBytes ?? 1024 * 1024;
    const timeout = opts.timeout ?? 15000;
    return new Promise((resolve, reject) => {
      const req = https.get(
        url,
        { headers: { Accept: 'application/vnd.github+json', 'User-Agent': `${ua} Build ${build}` } },
        (res) => {
          if (res.statusCode === 404 && opts.notFoundMessage) {
            res.resume();
            reject(new AttestationError(opts.notFoundMessage));
            return;
          }
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error(`GitHub API returned HTTP ${res.statusCode}`));
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
            if (body.length > maxBytes) req.destroy(new Error('GitHub API response was too large'));
          });
          res.on('end', () => resolve(body));
        },
      );
      req.setTimeout(timeout, () => req.destroy(new Error('GitHub API request timed out')));
      req.on('error', reject);
    });
  }

  const fetchLatestRelease = (): Promise<Release> => fetchJson(`https://api.github.com/repos/${REPO}/releases/latest`);

  /** The changelog as the release tag has it, with its Unreleased entries credited to that build. */
  async function fetchNotes(latestBuild: number): Promise<ChangelogRelease[]> {
    const text = await fetchText(`https://raw.githubusercontent.com/${REPO}/v${latestBuild}/CHANGELOG.md`, {
      maxBytes: 512 * 1024,
    });
    return cutChangelog(parseChangelog(text), [], latestBuild).releases.filter(
      (release) => release.build !== null && release.build > build,
    );
  }

  /** Resolves to the verified digest, or throws an AttestationError. */
  async function verifyReleaseArtifact(file: string): Promise<string> {
    const digest = await sha256File(file);
    const data = await fetchJson(`https://api.github.com/repos/${REPO}/attestations/sha256:${digest}`, {
      maxBytes: 4 * 1024 * 1024,
      timeout: 30000,
      notFoundMessage: 'no build provenance attestation found for this download',
    });
    const attestations = data?.attestations ?? [];
    if (!attestations.length) {
      throw new AttestationError('no build provenance attestation found for this download');
    }
    let lastError: unknown = null;
    for (const attestation of attestations) {
      try {
        verifyBundle(attestation.bundle, digest);
        return digest;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new AttestationError('build provenance verification failed');
  }

  function pickAsset(release: Release): Asset | null {
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    const suffix =
      PLATFORM === 'darwin'
        ? `-mac-${arch}.zip`
        : PLATFORM === 'win32'
          ? `-win32-${arch}.zip`
          : process.env.APPIMAGE
            ? process.arch === 'arm64'
              ? '-linux-aarch64.AppImage'
              : '-linux-x86_64.AppImage'
            : `-linux-${arch}.tar.gz`;
    return (release.assets ?? []).find((a) => typeof a?.name === 'string' && a.name.endsWith(suffix)) ?? null;
  }

  /** The small code-only download, when the release was built for this exact app shell. */
  function pickCodeAsset(release: Release): Asset | null {
    if (!appShell || managedInstall() || process.env.SLICK_CODE_UPDATES === '0') return null;
    if (readCodeState().bad?.includes(releaseBuild(release))) return null;
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    const os = PLATFORM === 'darwin' ? 'mac' : PLATFORM;
    const suffix = `-code-${os}-${arch}-${appShell.id}.tar.gz`;
    return (release.assets ?? []).find((a) => typeof a?.name === 'string' && a.name.endsWith(suffix)) ?? null;
  }

  function download(url: string, dest: string, onProgress: (received: number, total: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const get = (u: string, redirects: number) => {
        https
          .get(u, { headers: { 'User-Agent': ua } }, (res) => {
            const status = res.statusCode ?? 0;
            if (status > 300 && status < 400 && res.headers.location) {
              res.resume();
              if (redirects > 5) {
                reject(new Error('too many redirects'));
                return;
              }
              get(res.headers.location, redirects + 1);
              return;
            }
            if (status !== 200) {
              res.resume();
              reject(new Error(`download returned HTTP ${status}`));
              return;
            }
            const total = Number.parseInt(String(res.headers['content-length'] ?? '0'), 10);
            let received = 0;
            const file = fs.createWriteStream(dest);
            res.on('data', (chunk) => {
              received += chunk.length;
              onProgress(received, total);
            });
            res.on('error', reject);
            file.on('error', reject);
            file.on('finish', () => file.close(() => resolve()));
            res.pipe(file);
          })
          .on('error', reject);
      };
      get(url, 0);
    });
  }

  function extract(archive: string, dir: string): Promise<void> {
    const [cmd, args]: [string, string[]] =
      PLATFORM === 'darwin'
        ? ['/usr/bin/ditto', ['-x', '-k', archive, dir]]
        : PLATFORM === 'linux'
          ? ['/usr/bin/tar', ['-xzf', archive, '-C', dir]]
          : [
              'powershell.exe',
              [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `Expand-Archive -LiteralPath ${psq(archive)} -DestinationPath ${psq(dir)} -Force`,
              ],
            ];
    return new Promise((resolve, reject) => {
      execFile(cmd, args, (error) => (error ? reject(error) : resolve()));
    });
  }

  /**
   * The app root inside an extracted archive: the bundle on macOS, the
   * executable's dir elsewhere, at the top level or one down. electron-builder's
   * layout isn't fixed across platforms/versions, so it is searched for.
   */
  function findStage(dir: string): string | null {
    const isRoot = (candidate: string): boolean => {
      if (MAC) return candidate.endsWith('.app') && fs.existsSync(path.join(candidate, 'Contents', 'MacOS'));
      return fs.existsSync(path.join(candidate, PLATFORM === 'win32' ? 'Slick.exe' : 'slick'));
    };

    if (!MAC && isRoot(dir)) return dir;
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return null;
    }
    for (const name of entries) {
      const full = path.join(dir, name);
      try {
        if (fs.statSync(full).isDirectory() && isRoot(full)) return full;
      } catch {}
    }
    return null;
  }

  /**
   * Hand the swap to a detached helper that waits for this process to exit.
   * `dir` is passed separately because `stage` can be the extraction dir
   * itself; deriving cleanup from it could delete a dir we don't own.
   */
  function install(stage: string, dir: string, relaunch = true): Promise<void> {
    const again = relaunch ? '1' : '';
    if (MAC) {
      const appPath = installRoot();
      const sh =
        'APP="$1"; STAGE="$2"; DIR="$3"; PID="$4"; while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done; ' +
        'rm -rf "$APP.old"; mv "$APP" "$APP.old" 2>/dev/null || true; ' +
        'if /usr/bin/ditto "$STAGE" "$APP"; then rm -rf "$APP.old"; else rm -rf "$APP"; mv "$APP.old" "$APP" 2>/dev/null || true; fi; ' +
        'if [ -f "$6" ] && /usr/bin/osascript -l JavaScript -e "$7" "$APP" "$6" >/dev/null 2>&1; then ' +
        'shasum -a 256 < "$APP/$(printf \'Icon\\r\')/..namedfork/rsrc" | cut -d" " -f1 > "$8"; fi; ' +
        'rm -rf "$DIR"; [ -z "$5" ] || open "$APP"';
      // Only carry the icon over while it is still the one Slick wrote.
      const icon = ownsBundleIcon(appPath, settingsDir()) ? savedIconPath() : '';
      const args = [appPath, stage, dir, String(process.pid), again, icon, SET_ICON_JXA, iconPrint(settingsDir())];
      spawn('/bin/sh', ['-c', sh, 'slick-updater', ...args], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      return Promise.resolve();
    }

    if (PLATFORM === 'linux' && process.env.APPIMAGE) {
      const image = process.env.APPIMAGE;
      swapAppImage(stage, image);
      fs.rmSync(dir, { recursive: true, force: true });
      if (relaunch) {
        const sh =
          'IMAGE="$1"; PID="$2"; while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done; exec "$IMAGE" >/dev/null 2>&1';
        spawn('/bin/sh', ['-c', sh, 'slick-updater', image, String(process.pid)], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      }
      return Promise.resolve();
    }

    if (PLATFORM === 'linux') {
      const appDir = path.dirname(process.execPath);
      const sh =
        'APP="$1"; STAGE="$2"; DIR="$3"; PID="$4"; while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done; ' +
        'rm -rf "$APP.old"; mv "$APP" "$APP.old" 2>/dev/null || true; ' +
        'if mv "$STAGE" "$APP"; then rm -rf "$APP.old"; else rm -rf "$APP"; mv "$APP.old" "$APP" 2>/dev/null || true; fi; ' +
        'rm -rf "$DIR"; [ -z "$5" ] || "$APP/slick" --no-sandbox >/dev/null 2>&1 &';
      spawn('/bin/sh', ['-c', sh, 'slick-updater', appDir, stage, dir, String(process.pid), again], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      return Promise.resolve();
    }

    const appDir = path.dirname(process.execPath);
    const ps1 = path.join(dir, 'slick-update.ps1');
    const lines = [
      'param([int]$ProcId,[string]$App,[string]$Stage,[string]$Dir,[int]$Relaunch)',
      '$ErrorActionPreference = "SilentlyContinue"',
      'while (Get-Process -Id $ProcId -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 }',
      '$deadline = (Get-Date).AddSeconds(20)',
      'while ((Get-Process Slick -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$App\\*" }) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 200 }',
      'Start-Sleep -Milliseconds 500',
      'robocopy $Stage $App /MIR /R:10 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null',
      '$env:ELECTRON_NO_ATTACH_CONSOLE = "1"',
      'if ($Relaunch) { Start-Process -FilePath (Join-Path $App "Slick.exe") -WorkingDirectory $App }',
      'Remove-Item -Recurse -Force $Dir',
    ];
    fs.writeFileSync(ps1, lines.join('\r\n'));

    // libuv puts every Windows child into a kill-on-close job, so a helper
    // spawned directly dies with Slick and the update never installs.
    // `detached` doesn't help (powershell.exe never runs as DETACHED_PROCESS),
    // but grandchildren may break away, so a throwaway launcher starts the
    // real helper via Start-Process. The paths are ours and contain no `"`.
    const helperArgs = [
      '-NoProfile -ExecutionPolicy Bypass',
      `-File "${ps1}"`,
      `-ProcId ${process.pid}`,
      `-App "${appDir}"`,
      `-Stage "${stage}"`,
      `-Dir "${dir}"`,
      `-Relaunch ${relaunch ? 1 : 0}`,
    ].join(' ');
    const launcher = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Start-Process powershell.exe -WindowStyle Hidden -ArgumentList ${psq(helperArgs)}`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    // The launcher is still in the job, so don't exit until it has handed off.
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 10_000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      launcher.once('exit', done);
      launcher.once('error', done);
    });
  }

  let status: UpdateStatus = { state: 'idle' };
  let availableRelease: Release | null = null;
  let pendingInstall: { stage: string; dir: string } | null = null;
  let pendingCode = false;
  let notes: ChangelogRelease[] | undefined;
  let busy = false;

  function publish(next: UpdateStatus): void {
    status = { ...next, notes };
    broadcast('slick:update-status', status);
  }

  /** Slack's own windows carry the taskbar/dock progress; -1 clears it. */
  function setTaskbarProgress(fraction: number): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      try {
        win.setProgressBar(fraction);
      } catch {}
    }
  }

  function setProgress(data: Progress): void {
    publish({
      ...status,
      state: 'downloading',
      latestBuild: releaseBuild(availableRelease),
      title: data.title,
      detail: data.detail,
      percent: data.indeterminate ? undefined : data.percent,
    });
  }

  // Apply quietly on normal quit, or relaunch only after an explicit click.
  let relaunch = false;
  app.on('will-quit', (event) => {
    if (!pendingInstall) return;
    event.preventDefault();
    const { stage, dir } = pendingInstall;
    pendingInstall = null;
    void install(stage, dir, relaunch).finally(() => app.exit(0));
  });

  async function downloadWithProgress(url: string, archive: string, share: number): Promise<void> {
    setTaskbarProgress(0);
    setProgress({ title: 'Downloading update', percent: 0, detail: 'Starting…' });
    let lastTime = Date.now();
    let lastReceived = 0;
    let speed = 0;
    let lastProgressAt = 0;
    await download(url, archive, (received, total) => {
      const now = Date.now();
      const dt = (now - lastTime) / 1000;
      if (dt >= 0.25) {
        const instant = (received - lastReceived) / dt;
        speed = speed ? speed * 0.6 + instant * 0.4 : instant;
        lastTime = now;
        lastReceived = received;
      }
      if (now - lastProgressAt < 250 && (!total || received < total)) return;
      lastProgressAt = now;
      const fraction = total ? received / total : 0;
      const pct = Math.round(fraction * 100);
      const rate = `${fmtBytes(speed)}/s`;
      setTaskbarProgress(fraction * share);
      setProgress(
        total
          ? {
              title: 'Downloading update',
              percent: pct,
              detail: `${fmtBytes(received)} / ${fmtBytes(total)}  ·  ${rate}  ·  ${fmtEta((total - received) / speed)} left`,
            }
          : {
              title: 'Downloading update',
              indeterminate: true,
              detail: `${fmtBytes(received)} downloaded  ·  ${rate}`,
            },
      );
    });
  }

  function fail(release: Release, error: unknown): void {
    setTaskbarProgress(-1);
    const blocked = error instanceof AttestationError;
    const reason = String((error as Error)?.message ?? error);
    publish({
      state: 'error',
      latestBuild: releaseBuild(release),
      detail: blocked
        ? `Build provenance verification failed: ${reason}. Slick refused to install this download.`
        : reason,
    });
  }

  /** True when installed; false to fall back to the full download. Throws only on provenance failures. */
  async function performCode(release: Release, asset: Asset): Promise<boolean> {
    const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'slick-code-'));
    try {
      const archive = path.join(dir, 'code.tar.gz');
      await downloadWithProgress(asset.browser_download_url!, archive, 0.8);
      setTaskbarProgress(0.9);
      setProgress({ title: 'Verifying update', indeterminate: true, detail: 'Checking build provenance…' });
      await verifyReleaseArtifact(archive);
      setProgress({ title: 'Preparing update', indeterminate: true, detail: 'Installing…' });
      installCodePack(fs.readFileSync(archive), appShell!, releaseBuild(release));
      return true;
    } catch (error) {
      if (error instanceof AttestationError) throw error;
      console.error('[slick] code-only update failed; downloading the full app instead:', error);
      return false;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  async function perform(release: Release): Promise<void> {
    const codeAsset = pickCodeAsset(release);
    if (codeAsset?.browser_download_url) {
      try {
        if (await performCode(release, codeAsset)) {
          pendingCode = true;
          setTaskbarProgress(-1);
          publish({ state: 'ready', latestBuild: releaseBuild(release), kind: 'code', size: codeAsset.size });
          return;
        }
      } catch (error) {
        fail(release, error);
        return;
      }
    }

    const asset = pickAsset(release);
    if (!asset?.browser_download_url || selfUpdateBlocker()) {
      await shell.openExternal(release.html_url || RELEASES_URL);
      return;
    }
    let dir = '';
    let stage: string;
    try {
      dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'slick-update-'));
      const archive = path.join(dir, asset.name ?? 'slick-update');
      await downloadWithProgress(asset.browser_download_url, archive, 0.85);

      setTaskbarProgress(0.9);
      setProgress({
        title: 'Verifying update',
        indeterminate: true,
        detail: 'Checking build provenance…',
      });
      await verifyReleaseArtifact(archive);

      setTaskbarProgress(0.95);
      if (PLATFORM === 'linux' && process.env.APPIMAGE) {
        setProgress({
          title: 'Preparing update',
          indeterminate: true,
          detail: 'Staging AppImage…',
        });
        stage = stageAppImage(archive, process.env.APPIMAGE);
      } else {
        setProgress({ title: 'Preparing update', indeterminate: true, detail: 'Extracting…' });
        await extract(archive, dir);
        const found = findStage(dir);
        if (!found) throw new Error('the update archive did not contain a Slick application');
        stage = found;
      }

      setTaskbarProgress(1);
      setProgress({ title: 'Update ready', percent: 100, detail: 'Ready to restart.' });
    } catch (error) {
      try {
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
      fail(release, error);
      return;
    }

    pendingInstall = { stage, dir };
    setTaskbarProgress(-1);
    publish({ state: 'ready', latestBuild: releaseBuild(release), kind: 'full' });
  }

  function offer(release: Release): void {
    availableRelease = release;
    const latestBuild = releaseBuild(release);
    const codeAsset = pickCodeAsset(release);
    const available = (): UpdateStatus => ({
      state: 'available',
      latestBuild,
      kind: codeAsset ? 'code' : 'full',
      size: (codeAsset ?? pickAsset(release))?.size,
      detail: codeAsset ? undefined : selfUpdateBlocker() || undefined,
    });
    publish(available());
    fetchNotes(latestBuild)
      .then((fetched) => {
        notes = fetched;
        publish(status.state === 'available' && status.latestBuild === latestBuild ? available() : status);
      })
      .catch(() => {});
  }

  async function activate(): Promise<void> {
    if (busy) return;
    if (pendingCode) {
      app.relaunch();
      app.quit();
      return;
    }
    if (pendingInstall) {
      relaunch = true;
      app.quit();
      return;
    }
    if (!availableRelease) return;
    busy = true;
    try {
      await perform(availableRelease);
    } finally {
      busy = false;
    }
  }

  /** The background check: silent unless there is something to offer. */
  async function checkForUpdates(): Promise<void> {
    if (!build || busy || pendingInstall || pendingCode || availableRelease) return;
    const now = Date.now();
    const state = readState();
    writeState({ ...state, lastCheckedAt: now });

    let release: Release;
    try {
      release = await fetchLatestRelease();
    } catch {
      return;
    }

    const latestBuild = releaseBuild(release);
    if (latestBuild <= build) return;

    offer(release);
  }

  /** The menu item: always says something, even when there is no update. */
  async function manualCheckForUpdates({ quiet = false } = {}): Promise<UpdateResult> {
    if (busy || pendingInstall || pendingCode)
      return {
        state: 'available',
        latestBuild: status.latestBuild ?? build,
        message: 'An update is already downloading or ready to apply!',
      };
    const say = (options: Electron.MessageBoxOptions) => {
      if (!quiet) dialog.showMessageBox(options).catch(() => {});
    };

    if (!build) {
      const message = 'This is a development build, so Slick cannot check for updates.';
      say({
        type: 'info',
        title: 'Slick updates',
        message: 'Update checking is unavailable',
        detail: message,
        buttons: ['OK'],
      });
      return { state: 'unsupported', message };
    }

    let release: Release;
    try {
      writeState({ ...readState(), lastCheckedAt: Date.now() });
      release = await fetchLatestRelease();
    } catch (error) {
      const reason = String((error as Error)?.message ?? error);
      say({
        type: 'error',
        title: 'Slick update check failed',
        message: 'Could not check for updates',
        detail: `${reason}. Try again later.`,
        buttons: ['OK'],
      });
      return { state: 'error', message: `Could not check for updates: ${reason}` };
    }

    const latestBuild = releaseBuild(release);
    if (latestBuild <= build) {
      say({
        type: 'info',
        title: 'Slick is up to date',
        message: "You're running the latest version of Slick",
        detail: `Build ${build} is the newest available.`,
        buttons: ['OK'],
      });
      return { state: 'latest', message: `Slick is up to date. Build ${build} is the newest available.` };
    }

    if (!busy && !pendingInstall) offer(release);
    return { state: 'available', latestBuild, message: `Build ${latestBuild} is available.` };
  }

  function scheduleUpdateChecks(): void {
    if (!build) return;
    const run = () => {
      void checkForUpdates();
      setTimeout(run, CHECK_INTERVAL_MS);
    };
    app
      .whenReady()
      .then(() => {
        // Delay the first check so it doesn't compete with Slack's boot.
        setTimeout(run, 30_000);
      })
      .catch(() => {});
  }

  const info = () => ({ version, build, lastCheckedAt: readState().lastCheckedAt ?? 0 });

  return {
    RELEASES_URL,
    readState,
    info,
    scheduleUpdateChecks,
    manualCheckForUpdates,
    getStatus: () => status,
    activate,
  };
}
