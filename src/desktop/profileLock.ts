import fs from 'node:fs';
import path from 'node:path';

export function profileLockState(dir: string): 'none' | 'live' | 'stale' {
  let owner: string;
  try {
    owner = fs.readlinkSync(path.join(dir, 'SingletonLock'));
  } catch {
    return 'none';
  }
  const match = /-(\d+)$/.exec(owner);
  const pid = Number(match?.[1]);
  if (!Number.isSafeInteger(pid) || pid <= 0) return 'live';
  try {
    process.kill(pid, 0);
    return 'live';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH' ? 'stale' : 'live';
  }
}

export function clearStaleProfileLock(dir: string): void {
  if (profileLockState(dir) !== 'stale') return;
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    const file = path.join(dir, name);
    try {
      if (fs.lstatSync(file).isSymbolicLink()) fs.unlinkSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  console.log('[slick] cleared a stale profile lock');
}
