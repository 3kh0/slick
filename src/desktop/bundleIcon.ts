import { execFile } from 'node:child_process';
import path from 'node:path';
import { app } from 'electron';
import { readFinderIcon, savedIcon, syncBundleIcon } from './bundleIconState.ts';
import { settingsDir } from './paths.ts';

// Takes the .app and an image; without an image the bundle's own icon comes back.
export const SET_ICON_JXA = `ObjC.import('AppKit');
function run([bundle, file]) {
  const image = file ? $.NSImage.alloc.initWithContentsOfFile(file) : $();
  if (file && image.isNil()) throw new Error('unreadable icon');
  if (!$.NSWorkspace.sharedWorkspace.setIconForFileOptions(image, bundle, 0)) throw new Error('could not set the icon');
}`;

export const savedIconPath = () => savedIcon(settingsDir());

let queue = Promise.resolve();

function setIcon(...args: (string | undefined)[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', SET_ICON_JXA, ...args.filter((arg) => arg !== undefined)],
      { timeout: 15_000 },
      (error) => (error ? reject(error) : resolve()),
    );
  });
}

/** app.dock.setIcon only lasts while Slick runs; this one stays on Slick.app after it quits. */
export function applyBundleIcon(image: Electron.NativeImage | null): void {
  if (process.platform !== 'darwin' || !app.isPackaged) return;
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  if (!bundle.endsWith('.app')) return;
  const png = image?.toPNG() ?? null;
  queue = queue
    .then(() => syncBundleIcon(bundle, png, settingsDir(), { setIcon, readIcon: readFinderIcon }))
    .catch((error) => console.error('[slick] could not update the app icon:', error));
}
