import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DIST_DESKTOP, ROOT } from './paths.ts';

export const DEV_DIR = path.join(ROOT, 'work', 'dev');
export const STATE_FILE = path.join(DEV_DIR, 'state.json');
export const CONSOLE_LOG = path.join(DEV_DIR, 'console.jsonl');
export const EVENTS_LOG = path.join(DEV_DIR, 'events.jsonl');
export const MAIN_LOG = path.join(DEV_DIR, 'main.log');
export const RUNNER_LOG = path.join(DEV_DIR, 'runner.log');
export const SHOTS_DIR = path.join(DEV_DIR, 'shots');

const PORT_BASE = 9300;
const PORT_RANGE = 400;
const MAX_LOG_BYTES = 20 * 1024 * 1024;

export type DevState = {
  runnerPid: number;
  electronPid?: number;
  port?: number;
  mainTarget?: string;
  profile: string;
  label: string;
  background?: boolean;
  startedAt: string;
  ready: boolean;
};

export type ConsoleEntry = { t: string; level: string; text: string; target?: string };
export type DevEvent = { t: string; type: string; [key: string]: unknown };

// Stable per checkout, so parallel worktrees don't collide.
export function preferredPort(root = ROOT): number {
  let hash = 0x811c9dc5;
  for (const char of root) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return PORT_BASE + (hash % PORT_RANGE);
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

export async function choosePort(start = preferredPort()): Promise<number> {
  for (let i = 0; i < 20; i++) {
    const port = PORT_BASE + ((start - PORT_BASE + i) % PORT_RANGE);
    if (await portFree(port)) return port;
  }
  throw new Error(`no free debugging port near ${start}`);
}

export function alive(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function commandLine(pid: number): string {
  const [file, args] =
    process.platform === 'win32'
      ? [
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
          ],
        ]
      : ['ps', ['-ww', '-o', 'command=', '-p', String(pid)]];
  try {
    return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch {
    return '';
  }
}

// A state file can outlive its runner, and the pid can be reused by an unrelated process.
const isRunner = (pid: number) => alive(pid) && commandLine(pid).includes('desktop.ts');
const isDevElectron = (pid: number) => alive(pid) && commandLine(pid).includes(DIST_DESKTOP);

function readStateFile(file: string): DevState | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function readState(file = STATE_FILE, runner = isRunner): DevState | null {
  const state = readStateFile(file);
  return state && runner(state.runnerPid) ? state : null;
}

// The Electron left behind by a runner that was killed before it could clean up.
export function orphanPid(file = STATE_FILE, runner = isRunner, electron = isDevElectron): number | undefined {
  const state = readStateFile(file);
  if (!state?.electronPid || runner(state.runnerPid)) return undefined;
  return electron(state.electronPid) ? state.electronPid : undefined;
}

export async function killAll(pids: number[]): Promise<void> {
  const signal = (pid: number, name: NodeJS.Signals) => {
    try {
      process.kill(pid, name);
    } catch {}
  };
  for (const pid of pids) signal(pid, 'SIGTERM');
  const end = Date.now() + 10_000;
  while (Date.now() < end && pids.some(alive)) await new Promise((resolve) => setTimeout(resolve, 200));
  for (const pid of pids.filter(alive)) signal(pid, 'SIGKILL');
}

const LOCK_STALE_MS = 30_000;

export function claimState(state: DevState, file = STATE_FILE, runner = isRunner): boolean {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) fs.rmSync(lock, { force: true });
  } catch {}
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
  try {
    if (readState(file, runner)) return false;
    writeState(state, file);
    return true;
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

export function writeState(state: DevState, file = STATE_FILE): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
}

export function clearState(file = STATE_FILE): void {
  fs.rmSync(file, { force: true });
}

export function rotateLog(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.renameSync(file, `${file}.1`);
}

export function appendJsonl(file: string, entry: object): void {
  try {
    if (fs.statSync(file).size > MAX_LOG_BYTES) rotateLog(file);
  } catch {}
  // losing a log line must not stop the runner, which would take the app with it
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch {}
}

export function readJsonl<T>(file: string): T[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const entries: T[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {}
  }
  return entries;
}

export function logEvent(type: string, data: Record<string, unknown> = {}): void {
  appendJsonl(EVENTS_LOG, { t: new Date().toISOString(), type, ...data });
}
