// Finds the installed Slack's resources directory (the one holding app.asar).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { settingsDir } from './paths.js';
import { downloadedSlackResources } from './linuxArm64SlackPaths.js';

const MAC_DEFAULT_APP = '/Applications/Slack.app';
const HOME = process.env.HOME || '';

const FLATPAK_SLACK = 'flatpak/app/com.slack.Slack/current/active/files/extra';

const LINUX_CANDIDATES = [
  '/run/host/usr/lib/slack',
  '/run/host/opt/Slack',
  '/run/host/opt/slack',
  '/usr/lib/slack',
  '/opt/Slack',
  '/opt/slack',
  // Flatpak keeps the Electron files in extra/, not at the deployment root.
  `/var/lib/${FLATPAK_SLACK}`,
  // Flatpak preserves a custom host data directory in HOST_XDG_DATA_HOME.
  path.join(HOME, '.local/share', FLATPAK_SLACK),
  path.join(
    process.env.HOST_XDG_DATA_HOME || process.env.XDG_DATA_HOME || path.join(HOME, '.local/share'),
    FLATPAK_SLACK,
  ),
  // Nix profiles expose Slack's lib/slack/resources/app.asar symlink.
  '/run/current-system/sw/lib/slack',
  path.join(HOME, '.nix-profile/lib/slack'),
  path.join('/etc/profiles/per-user', process.env.USER || '', 'lib/slack'),
  // Last, so a native package wins over the snap.
  '/snap/slack/current/usr/lib/slack',
];

function compareVersion(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

const hasAsar = (resources: string) => fs.existsSync(path.join(resources, 'app.asar'));

/** A user-pinned Slack location, written by the installer's --slack-app flag. */
function pinnedSlackApp(): string {
  try {
    return fs.readFileSync(path.join(settingsDir(), 'slack-app-path'), 'utf8').trim();
  } catch {
    return '';
  }
}

/** The Slack.app Slick runs on: the installer's pin, else /Applications. */
export function macSlackApp(): string {
  return pinnedSlackApp() || MAC_DEFAULT_APP;
}

function findMac(): string {
  const resources = path.join(macSlackApp(), 'Contents', 'Resources');
  return hasAsar(resources) ? resources : '';
}

function macSlackElectronVersion(resources: string): string {
  const plist = path.join(
    path.dirname(resources),
    'Frameworks',
    'Electron Framework.framework',
    'Resources',
    'Info.plist',
  );
  try {
    const raw = fs.readFileSync(plist);
    if (!raw.subarray(0, 6).equals(Buffer.from('bplist'))) {
      const match = /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/.exec(raw.toString('utf8'));
      if (match) return match[1].trim();
    }
    return execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleVersion', 'raw', '-o', '-', plist], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return '';
  }
}

/**
 * Slack's Electron version, or ''. macOS: the framework's Info.plist; elsewhere
 * electron-builder's `version` file one level above `resources`.
 */
function electronVersionAt(resources: string): string {
  if (process.platform === 'darwin') return macSlackElectronVersion(resources);
  try {
    return fs
      .readFileSync(path.join(path.dirname(resources), 'version'), 'utf8')
      .trim()
      .replace(/^v/, '');
  } catch {
    return '';
  }
}

export const slackElectronVersion = (asar: string) => electronVersionAt(path.dirname(asar));

export function slackVersion(asar: string): string {
  try {
    return JSON.parse(fs.readFileSync(path.join(asar, 'package.json'), 'utf8')).version || '';
  } catch {
    return /(?:app-|Slack_)(\d+\.\d+\.\d+)/.exec(asar)?.[1] || '';
  }
}

export type SlackInstallKind = 'override' | 'pinned' | 'msix' | 'standalone' | 'flatpak' | 'snap' | '';

export function slackInstallKind(asar: string): SlackInstallKind {
  if (process.env.SLICK_SLACK_RESOURCES) return 'override';
  const pinned = pinnedSlackApp();
  if (pinned && asar.startsWith(pinned)) return 'pinned';
  if (/[\\/]WindowsApps[\\/]/i.test(asar)) return 'msix';
  if (/[\\/]flatpak[\\/]app[\\/]com\.slack\.Slack[\\/]/.test(asar)) return 'flatpak';
  if (asar.startsWith('/snap/')) return 'snap';
  if (process.platform === 'win32' && /[\\/]slack[\\/]app-\d/i.test(asar)) return 'standalone';
  return '';
}

export function slackDownloadUrl(platform: NodeJS.Platform = process.platform): string {
  return `https://slack.com/downloads/${platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux'}`;
}

/** COFF machine word -> arch, so an arm64 Slick does not adopt an x64 Slack. */
function peArch(file: string): string {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0x3c);
    const machine = Buffer.alloc(2);
    fs.readSync(fd, machine, 0, 2, header.readUInt32LE(0) + 4);
    const value = machine.readUInt16LE(0);
    return value === 0x8664 ? 'x64' : value === 0xaa64 ? 'arm64' : '';
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function regQuery(args: string[]): string {
  try {
    return execFileSync('reg', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return '';
  }
}

function findWindowsStandalone(): string[] {
  const base = path.join(process.env.LOCALAPPDATA || '', 'slack');
  let dirs: string[] = [];
  try {
    dirs = fs.readdirSync(base).filter((name) => /^app-\d/.test(name));
  } catch {
    return [];
  }
  dirs.sort((a, b) => compareVersion(b.slice(4), a.slice(4)));
  return dirs.map((dir) => path.join(base, dir, 'resources')).filter(hasAsar);
}

// WindowsApps is ACL-locked, so read the install location from the registry.
function findWindowsMsix(): string[] {
  const base = [
    'HKLM',
    'SOFTWARE',
    'Classes',
    'Local Settings',
    'Software',
    'Microsoft',
    'Windows',
    'CurrentVersion',
    'AppModel',
    'PackageRepository',
    'Packages',
  ].join('\\');

  const families = regQuery(['query', base])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /com\.tinyspeck\.slackdesktop_/.test(line))
    .map((line) => line.split('\\').pop() as string);

  families.sort((a, b) => compareVersion(b.split('_')[1] || '0', a.split('_')[1] || '0'));

  const found: string[] = [];
  for (const family of families) {
    const out = regQuery(['query', `${base}\\${family}`, '/v', 'Path']);
    const match = out.match(/Path\s+REG_SZ\s+(.+?)\s*$/m);
    if (!match) continue;
    const resources = path.join(match[1].trim(), 'app', 'resources');
    if (hasAsar(resources)) found.push(resources);
  }
  return found;
}

type WindowsCache = {
  resources: string;
  electronMajor: number;
  arch: string;
  standaloneLatest: string;
};

const WINDOWS_CACHE_FILE = 'slack-path-cache.json';

function readWindowsCache(file: string): WindowsCache | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      parsed &&
      typeof parsed.resources === 'string' &&
      typeof parsed.electronMajor === 'number' &&
      typeof parsed.arch === 'string' &&
      typeof parsed.standaloneLatest === 'string'
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeWindowsCache(file: string, entry: WindowsCache): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(entry)}\n`);
    fs.renameSync(tmp, file);
  } catch {}
}

export function resolveWindowsResources(opts: {
  cacheFile: string;
  ours: { arch: string; electronMajor: number };
  hasAsar: (resources: string) => boolean;
  standalone: () => string[];
  msix: () => string[];
  probe: { arch: (resources: string) => string; electronMajor: (resources: string) => number };
}): string {
  const standalone = opts.standalone();
  const standaloneLatest = standalone[0] ?? '';
  const cached = readWindowsCache(opts.cacheFile);
  if (
    cached &&
    cached.electronMajor === opts.ours.electronMajor &&
    cached.arch === opts.ours.arch &&
    cached.standaloneLatest === standaloneLatest &&
    opts.hasAsar(cached.resources)
  ) {
    return cached.resources;
  }

  const candidates = [...standalone, ...opts.msix()];
  if (!candidates.length) return '';

  const picked = pickSlackResources(candidates, opts.probe, opts.ours);
  if (picked) {
    writeWindowsCache(opts.cacheFile, {
      resources: picked,
      electronMajor: opts.ours.electronMajor,
      arch: opts.ours.arch,
      standaloneLatest,
    });
  }
  return picked;
}

function findWindows(): string {
  const pinned = pinnedSlackApp();
  if (pinned && hasAsar(pinned)) return pinned;

  return resolveWindowsResources({
    cacheFile: path.join(settingsDir(), WINDOWS_CACHE_FILE),
    ours: {
      arch: process.arch,
      electronMajor: Number.parseInt(process.versions.electron, 10) || 0,
    },
    hasAsar,
    standalone: findWindowsStandalone,
    msix: findWindowsMsix,
    probe: {
      arch: (resources) => peArch(path.join(path.dirname(resources), 'slack.exe')),
      electronMajor: (resources) => Number.parseInt(electronVersionAt(resources), 10) || 0,
    },
  });
}

/**
 * Windows won't load a native module of another arch into our process, and
 * Slack's natives only load under a matching Electron major, so with several
 * installs (an old Squirrel dir beside a Store copy) take the one that runs.
 */
export function pickSlackResources(
  candidates: string[],
  probe: {
    arch: (resources: string) => string;
    electronMajor: (resources: string) => number;
  },
  ours = {
    arch: process.arch as string,
    electronMajor: Number.parseInt(process.versions.electron, 10) || 0,
  },
): string {
  const sameArch = candidates.filter((resources) => probe.arch(resources) === ours.arch);
  const pool = sameArch.length ? sameArch : candidates;
  return pool.find((resources) => probe.electronMajor(resources) === ours.electronMajor) || pool[0] || '';
}

function findLinux(): string {
  const pinned = pinnedSlackApp();
  if (pinned && hasAsar(pinned)) return pinned;

  for (const dir of LINUX_CANDIDATES) {
    const resources = path.join(dir, 'resources');
    if (hasAsar(resources)) return resources;
  }
  if (process.arch === 'arm64') {
    const cached = downloadedSlackResources();
    if (hasAsar(cached)) return cached;
  }
  return '';
}

/** '' when Slack is not found. SLICK_SLACK_RESOURCES overrides, for dev and tests. */
export function findSlackResources(): string {
  const override = process.env.SLICK_SLACK_RESOURCES;
  if (override) return hasAsar(override) ? override : '';

  if (process.platform === 'darwin') return findMac();
  if (process.platform === 'win32') return findWindows();
  return findLinux();
}

export function findSlackAsar(): string {
  const resources = findSlackResources();
  return resources ? path.join(resources, 'app.asar') : '';
}
