// Dev runner: build the loader, launch it with the project's Electron, then
// rebuild on save. A file only one renderer plugin uses hot-swaps that plugin;
// other page code reloads Slack; main/preload code restarts Electron.
// `node scripts/desktop.ts [--detach] [--cdp] [--copy-installed] [--safe-mode]`

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, openSync, readFileSync, rmSync, watch } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Metafile } from 'esbuild';
import { buildDesktop, stageApp } from './build/desktop.ts';
import { buildHotPlugin, HOT_DIR } from './build/hot.ts';
import { sleep } from './lib/cdp.ts';
import { startMonitor } from './lib/devMonitor.ts';
import { copyInstalledProfile } from './lib/devProfile.ts';
import {
  alive,
  choosePort,
  claimState,
  clearState,
  CONSOLE_LOG,
  type DevState,
  EVENTS_LOG,
  killAll,
  logEvent,
  MAIN_LOG,
  orphanPid,
  readState,
  rotateLog,
  RUNNER_LOG,
  STATE_FILE,
  writeState,
} from './lib/devState.ts';
import { DIST_DESKTOP, ROOT, SRC, THEMES } from './lib/paths.ts';
import { repoPath } from './lib/plugin.ts';
import { clearStaleProfileLock } from '../src/desktop/profileLock.ts';

// Same Electron that gets packaged; the package's main export is its binary path.
const electron = String(createRequire(import.meta.url)('electron'));
if (!existsSync(electron)) {
  console.error(`No Electron at ${electron}. Run: bun install`);
  process.exit(1);
}

const COPY_FLAG = '--copy-installed';
const DETACH_FLAG = '--detach';
const CDP_FLAG = '--cdp';
const PORT_FLAG = /^--remote-debugging-port=(\d+)$/;
const args = process.argv.slice(2);

const running = readState();
if (running) {
  console.log(
    `[dev] already running (pid ${running.runnerPid}, port ${running.port ?? 'none'}); stop it with: bun run cdp stop`,
  );
  process.exit(args.includes(DETACH_FLAG) ? 0 : 1);
}

if (args.includes(DETACH_FLAG)) await detach();

// Runs this script again in the background and returns once Slick has loaded.
async function detach(): Promise<never> {
  rotateLog(RUNNER_LOG);
  const out = openSync(RUNNER_LOG, 'a');
  const script = fileURLToPath(import.meta.url);
  const runner = spawn(process.execPath, [...process.execArgv, script, ...args.filter((a) => a !== DETACH_FLAG)], {
    cwd: ROOT,
    env: { SLICK_BACKGROUND: '1', ...process.env, SLICK_DEV_DETACHED: '1' },
    detached: true,
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  runner.unref();
  console.log(`[dev] started in the background (pid ${runner.pid}); output: ${path.relative(ROOT, RUNNER_LOG)}`);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await sleep(500);
    if (!alive(runner.pid)) {
      const tail = readFileSync(RUNNER_LOG, 'utf8').split('\n').slice(-30).join('\n');
      console.error(`[dev] the runner exited during startup:\n${tail}`);
      process.exit(1);
    }
    const state = readState();
    if (state && state.runnerPid === runner.pid && state.ready) {
      console.log(`[dev] READY port=${state.port}`);
      process.exit(0);
    }
  }
  console.error('[dev] still starting after 180 s (a new profile needs a sign-in); check: bun run cdp status');
  process.exit(2);
}

const requestedPort = args.map((a) => PORT_FLAG.exec(a)?.[1]).find(Boolean);
// The port has no authentication and reaches the signed-in session, so it's only opened when asked for.
const wantsPort = args.includes(CDP_FLAG) || process.env.SLICK_DEV_DETACHED === '1';
const port = requestedPort ? Number(requestedPort) : wantsPort ? await choosePort() : undefined;
const background = process.env.SLICK_BACKGROUND === '1';
const electronArgs = [
  ...args.filter((arg) => arg !== COPY_FLAG && arg !== CDP_FLAG),
  ...(requestedPort || !port ? [] : [`--remote-debugging-port=${port}`]),
];

// Separate profile so dev can't mangle the real install's session. Point
// SLICK_HANDOFF_PROFILE at "~/Library/Application Support/Slick" to reuse it.
const profile = process.env.SLICK_HANDOFF_PROFILE || path.join(ROOT, 'work', 'dev-profile');

const state: DevState = {
  runnerPid: process.pid,
  port,
  profile,
  label: devLabel(),
  background,
  startedAt: new Date().toISOString(),
  ready: false,
};
const orphan = orphanPid();
if (orphan) {
  console.log(`[dev] stopping the dev app a killed runner left behind (pid ${orphan})`);
  await killAll([orphan]);
}
if (!claimState(state)) {
  console.error('[dev] another dev app started for this checkout; see: bun run cdp status');
  process.exit(1);
}

let child: ChildProcess | undefined;
const shutdown = () => {
  if (readState()?.runnerPid === process.pid) clearState();
  child?.kill();
};
process.on('exit', shutdown);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(0));

if (args.includes(COPY_FLAG)) {
  try {
    copyInstalledProfile(profile);
  } catch (error) {
    console.error(`[dev] couldn't copy the installed profile: ${(error as Error).message}`);
    process.exit(1);
  }
} else if (!existsSync(profile)) {
  console.log(`[dev] new profile; to start signed in, rerun with: bun run desktop:dev -- ${COPY_FLAG}`);
}
console.log(`[dev] profile: ${profile}`);

for (const file of [CONSOLE_LOG, EVENTS_LOG, MAIN_LOG]) rotateLog(file);
const mainLog = createWriteStream(MAIN_LOG, { flags: 'a' });
mainLog.on('error', () => {});

// Labels the window and icon with the branch, so parallel worktrees' dev builds stay apart.
function devLabel(): string {
  if (process.env.SLICK_DEV_LABEL !== undefined) return process.env.SLICK_DEV_LABEL;
  const git = (...gitArgs: string[]) => {
    try {
      return execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };
  const ref = git('branch', '--show-current') || git('rev-parse', '--short', 'HEAD');
  return ref.slice(ref.lastIndexOf('/') + 1);
}

let appInputs: Metafile['inputs'] = {};
let mainInputs = new Set<string>();

async function buildAll() {
  logEvent('build');
  const { app, main } = await buildDesktop({ debug: true, hot: true });
  appInputs = app.inputs;
  mainInputs = new Set(main.flatMap((m) => Object.keys(m.inputs)));
}

const rebuildApp = async () => void (appInputs = (await stageApp({ debug: true, hot: true })).inputs);

await buildAll();

let restarting = false;
const plistValue = (plist: string, key: string) =>
  execFileSync('plutil', ['-extract', key, 'raw', plist], { encoding: 'utf8' }).trim();

// The dock names a running app after its bundle, so macOS runs a renamed APFS clone of Electron.app.
// Its own bundle id keeps slack:// sign-in links from opening another Electron.app.
function devElectron(appLabel: string): string {
  if (process.platform !== 'darwin') return electron;
  const source = path.resolve(electron, '..', '..', '..');
  const name = appLabel ? `Slick (${appLabel.replace(/[/:]/g, '-')})` : 'Slick Dev';
  const dir = path.join(ROOT, 'work', 'dev-app.noindex');
  const bundle = path.join(dir, `${name}.app`);
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  const id = `com.github.electron.slick-dev-${createHash('sha256').update(ROOT).digest('hex').slice(0, 8)}`;
  const version = plistValue(path.join(source, 'Contents', 'Info.plist'), 'CFBundleVersion');
  if (
    !existsSync(plist) ||
    plistValue(plist, 'CFBundleVersion') !== version ||
    plistValue(plist, 'CFBundleIdentifier') !== id
  ) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    try {
      execFileSync('cp', ['-cR', source, bundle], { stdio: 'ignore' });
    } catch {
      rmSync(bundle, { recursive: true, force: true });
      execFileSync('cp', ['-R', source, bundle]);
    }
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
      execFileSync('plutil', ['-replace', key, '-string', name, plist]);
    }
    execFileSync('plutil', ['-replace', 'CFBundleIdentifier', '-string', id, plist]);
  }
  return path.join(bundle, 'Contents', 'MacOS', path.basename(electron));
}

function launch() {
  clearStaleProfileLock(profile);
  state.label = devLabel();
  child = spawn(devElectron(state.label), [DIST_DESKTOP, ...electronArgs], {
    stdio: ['inherit', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_ENABLE_LOGGING: '1',
      SLICK_DEV_LABEL: state.label,
      SLICK_HANDOFF_PROFILE: profile,
      SLICK_HOT: '1',
    },
  });
  const echo = !process.env.SLICK_DEV_DETACHED;
  child.stdout!.on('data', (chunk) => (echo && process.stdout.write(chunk), mainLog.write(chunk)));
  child.stderr!.on('data', (chunk) => (echo && process.stderr.write(chunk), mainLog.write(chunk)));
  Object.assign(state, { electronPid: child.pid, ready: false });
  writeState(state);
  logEvent('launch', { pid: child.pid, port });
  child.on('exit', (code) => {
    if (!restarting) process.exit(code ?? 0);
    restarting = false;
    launch();
  });
}

function restart() {
  if (!child) return;
  logEvent('restart');
  if (restarting) return;
  restarting = true;
  console.log('[dev] restarting Electron');
  const c = child;
  c.kill();
  setTimeout(() => c.kill('SIGKILL'), 5_000);
}

launch();
// `bun run cdp` can't find the app once someone clears work/dev
setInterval(() => {
  if (!existsSync(STATE_FILE)) writeState(state);
}, 1_000);
if (port) {
  console.log(`[dev] debugging port: ${port}`);
  startMonitor(port, {
    onReady() {
      state.ready = true;
      writeState(state);
      logEvent('ready');
      console.log(`[dev] READY port=${port}`);
    },
    onNotReady() {
      state.ready = false;
      writeState(state);
      logEvent('not-ready');
    },
    onMainTarget(id) {
      state.mainTarget = id;
      writeState(state);
    },
  });
}

let seq = Date.now();
async function notify(update: { reload: true } | { plugins: string[] }) {
  const file = path.join(HOT_DIR, 'update.json');
  await writeFile(`${file}.tmp`, JSON.stringify({ seq: ++seq, ...update }));
  await rename(`${file}.tmp`, file);
  logEvent('reload' in update ? 'reload-sent' : 'hot-sent', update);
}

const GENERATED = 'src/desktop/mainPlugins.generated.ts';
const PLUGIN_FILE = /^src\/plugins\/([^/]+)\//;

const importedOutside = (file: string, dir: string) =>
  Object.entries(appInputs).some(
    ([from, i]) =>
      !from.startsWith(dir) && !from.startsWith('slick-plugins:') && i.imports.some((x) => x.path === file),
  );

function classify(file: string): 'restart' | 'reload' | { plugin: string } | null {
  if (file === GENERATED) return null;
  if (mainInputs.has(file)) return 'restart';
  const plugin = PLUGIN_FILE.exec(file)?.[1];
  if (appInputs[file]) return plugin && !importedOutside(file, `src/plugins/${plugin}/`) ? { plugin } : 'reload';
  if (file.startsWith('themes/')) return 'reload';
  return plugin && /\/(index\.tsx?|main\.ts)$/.test(file) ? 'restart' : null;
}

const pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let queue = Promise.resolve();

function changed(root: string, name: string | null) {
  if (!name) return;
  pending.add(repoPath(path.join(root, name)));
  clearTimeout(timer);
  timer = setTimeout(() => {
    queue = queue.then(apply).catch((error) => {
      console.error(`[dev] ${error?.message ?? error}`);
      logEvent('build-failed', { message: String(error?.message ?? error).slice(0, 2_000) });
    });
  }, 100);
}

async function apply() {
  const files = [...pending];
  const actions = files.map(classify).filter((a) => a !== null);
  pending.clear();
  logEvent(actions.length ? 'change' : 'change-ignored', { files: files.slice(0, 20) });
  if (actions.includes('restart')) return buildAll().then(restart);
  if (actions.includes('reload')) return rebuildApp().then(() => notify({ reload: true }));

  const plugins = [...new Set(actions.map((a) => (a as { plugin: string }).plugin))];
  if (!plugins.length) return;
  await Promise.all(plugins.map(buildHotPlugin));
  await notify({ plugins });
  await rebuildApp();
  logEvent('rebuilt');
}

for (const root of [SRC, THEMES]) watch(root, { recursive: true }, (_event, name) => changed(root, name));
console.log('[dev] watching for changes');
