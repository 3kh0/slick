import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { settingsDir } from './paths.ts';

// Takes the .app and an image; without an image the bundle's own icon comes back.
export const SET_ICON_JXA = `ObjC.import('AppKit');
function run([bundle, file]) {
  const image = file ? $.NSImage.alloc.initWithContentsOfFile(file) : $();
  if (file && image.isNil()) throw new Error('unreadable icon');
  if (!$.NSWorkspace.sharedWorkspace.setIconForFileOptions(image, bundle, 0)) throw new Error('could not set the icon');
}`;

// Kept after use so the updater can put the icon back on the bundle it installs.
export const savedIconPath = () => path.join(settingsDir(), 'bundle-icon.png');

let queue = Promise.resolve();

function setIcon(...args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SET_ICON_JXA, ...args], { timeout: 15_000 }, (error) =>
      error ? reject(error) : resolve(),
    );
  });
}

async function sync(png: Buffer | null): Promise<void> {
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  if (!bundle.endsWith('.app')) return;
  const saved = savedIconPath();
  const previous = fs.existsSync(saved) ? fs.readFileSync(saved) : null;
  if (!png) {
    // Only undo an icon Slick set, not one the user chose in Finder.
    if (!previous) return;
    await setIcon(bundle);
    fs.rmSync(saved, { force: true });
    return;
  }
  // Finder keeps a custom icon in a file named "Icon\r"; an update drops it with the old bundle.
  if (previous?.equals(png) && fs.existsSync(path.join(bundle, 'Icon\r'))) return;
  fs.mkdirSync(path.dirname(saved), { recursive: true });
  fs.writeFileSync(saved, png);
  await setIcon(bundle, saved);
}

/** app.dock.setIcon only lasts while Slick runs; this one stays on Slick.app after it quits. */
export function applyBundleIcon(image: Electron.NativeImage | null): void {
  if (process.platform !== 'darwin' || !app.isPackaged) return;
  const png = image?.toPNG() ?? null;
  queue = queue.then(() => sync(png)).catch((error) => console.error('[slick] could not update the app icon:', error));
}
