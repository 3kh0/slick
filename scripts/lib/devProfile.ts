import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultConfigDir } from '../../src/desktop/paths.ts';
import { profileLockState } from '../../src/desktop/profileLock.ts';

const LOCKS = new Set(['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile', 'LOCK']);
const PROFILE_SKIP = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'GPUPersistentCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GraphiteDawnCache',
  'ShaderCache',
  'Crashpad',
  'blob_storage',
  'logs',
  'sentry',
]);
// `code` would boot instead of the dev build, and a staged Slack would replace the installed one
const SLICK_SKIP = new Set(['code', 'slack-staging', 'update-check.json']);

export function keepInCopy(rel: string): boolean {
  const parts = rel.split(/[\\/]/).filter(Boolean);
  if (!parts.length) return true;
  if (LOCKS.has(parts.at(-1)!)) return false;
  if (parts[0] === 'slick')
    return !(parts.length === 2 && (SLICK_SKIP.has(parts[1]) || /\.log(\.\d+)?$/.test(parts[1])));
  // v1 profiles keep Chromium's files in the config root rather than `profile/`.
  const inProfile = parts[0] === 'profile' ? parts.slice(1) : parts;
  if (!inProfile.length) return true;
  if (PROFILE_SKIP.has(inProfile[0])) return false;
  return !(inProfile[0] === 'Service Worker' && inProfile[1] === 'CacheStorage');
}

export function installedConfigDir(): string {
  const dir = defaultConfigDir();
  if (process.platform !== 'linux' || fs.existsSync(dir)) return dir;
  const flatpak = path.join(os.homedir(), '.var', 'app', 'dev.slick.Slick', 'config', 'slick');
  return fs.existsSync(flatpak) ? flatpak : dir;
}

export function profileInUse(dir: string, platform = process.platform): boolean {
  if (platform !== 'win32') return profileLockState(dir) === 'live';
  // Chromium holds `lockfile` open without write sharing, and deletes it on exit.
  const lock = path.join(dir, 'lockfile');
  try {
    fs.closeSync(fs.openSync(lock, 'r+'));
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

export function copyInstalledProfile(dest: string, from = installedConfigDir()): void {
  const src = path.resolve(from);
  dest = path.resolve(dest);
  if (src === dest) throw new Error(`the dev profile is the installed profile (${src}); nothing to copy`);
  if (!fs.existsSync(src)) throw new Error(`no installed Slick data at ${src}`);
  if (profileInUse(dest)) throw new Error(`a dev app is still running with ${dest}; quit it first`);
  // The installed app takes its single-instance lock in Electron's default userData, `Slick` on Linux.
  const lockDir = process.platform === 'linux' ? path.join(path.dirname(src), 'Slick') : src;
  if (profileInUse(lockDir)) {
    // Windows keeps the live profile's files locked, so a copy would fail partway.
    if (process.platform === 'win32') throw new Error('quit the installed Slick first; Windows locks its files');
    console.warn('[dev] the installed Slick is running; quit it if the copy comes up signed out');
  }

  const started = Date.now();
  const staging = `${dest}.copying-${process.pid}`;
  fs.rmSync(staging, { recursive: true, force: true });
  try {
    fs.cpSync(src, staging, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (file) => keepInCopy(path.relative(src, file)),
    });
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(staging, dest);
  console.log(`[dev] copied installed Slick data from ${src} (${Date.now() - started} ms)`);
}
