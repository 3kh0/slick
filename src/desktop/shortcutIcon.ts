import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import { encodeIco, ownsIcon } from './ico.ts';
import { settingsDir } from './paths.ts';

const ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

function shortcuts(): string[] {
  const roaming = path.join(app.getPath('appData'), 'Microsoft');
  const dirs = [
    app.getPath('desktop'),
    path.join(roaming, 'Windows', 'Start Menu', 'Programs'),
    path.join(roaming, 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
  ];
  return dirs.flatMap((dir) => {
    try {
      return fs
        .readdirSync(dir)
        .filter((name) => /^slick.*\.lnk$/i.test(name))
        .map((name) => path.join(dir, name));
    } catch {
      return [];
    }
  });
}

function writeIcon(image: Electron.NativeImage, dir: string): string {
  const ico = encodeIco(
    ICON_SIZES.map((size) => ({
      size,
      png: image.resize({ width: size, height: size, quality: 'best' }).toPNG(),
    })),
  );
  // Explorer caches icons by path, so each design needs its own.
  const file = path.join(dir, `${createHash('sha256').update(ico).digest('hex').slice(0, 16)}.ico`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, ico);
  }
  return file;
}

// The taskbar draws a pinned app from its shortcut, not its window. null goes back to the exe's icon.
export function applyShortcutIcon(image: Electron.NativeImage | null): void {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = process.execPath;
  const dir = path.join(settingsDir(), 'shortcut-icons');
  try {
    const icon = image ? writeIcon(image, dir) : exe;
    let updated = true;
    for (const file of shortcuts()) {
      try {
        const link = shell.readShortcutLink(file);
        if (link.target.toLowerCase() !== exe.toLowerCase() || !ownsIcon(link.icon, exe, dir)) continue;
        if ((link.icon || exe).toLowerCase() === icon.toLowerCase()) continue;
        if (!shell.writeShortcutLink(file, 'update', { target: link.target, icon, iconIndex: 0 })) updated = false;
      } catch (error) {
        updated = false;
        console.error(`[slick] could not update the icon of ${file}:`, error);
      }
    }
    if (!updated || !fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (path.join(dir, name) !== icon) fs.rmSync(path.join(dir, name), { force: true });
    }
  } catch (error) {
    console.error('[slick] could not update shortcut icons:', error);
  }
}
