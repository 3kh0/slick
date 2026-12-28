import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import installerIcon from '../../assets/icon.ico';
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
  if (!fs.existsSync(file) || fs.statSync(file).size !== ico.length) {
    fs.mkdirSync(dir, { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temp, ico);
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  return file;
}

// install.ps1 points source installs at the checkout's assets/icon.ico.
function isInstallerIcon(file: string): boolean {
  if (!/^[a-z]:\\.*\\assets\\icon\.ico$/i.test(file)) return false;
  return fs.statSync(file).size === installerIcon.length && fs.readFileSync(file).equals(installerIcon);
}

export function applyShortcutIcon(image: Electron.NativeImage | null): void {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = process.execPath;
  const dir = path.join(settingsDir(), 'shortcut-icons');
  let icon: string | undefined;
  let files: string[];
  try {
    files = shortcuts();
  } catch (error) {
    console.error('[slick] could not locate shortcuts:', error);
    return;
  }
  for (const file of files) {
    try {
      const link = shell.readShortcutLink(file);
      if (link.target.toLowerCase() !== exe.toLowerCase()) continue;
      if (!ownsIcon(link.icon, exe, dir, link.iconIndex, image ? isInstallerIcon : undefined)) continue;
      icon ??= image ? writeIcon(image, dir) : exe;
      if ((link.icon || exe).toLowerCase() === icon.toLowerCase()) continue;
      if (!shell.writeShortcutLink(file, 'update', { target: link.target, icon, iconIndex: 0 }))
        console.error(`[slick] could not update the icon of ${file}`);
    } catch (error) {
      console.error(`[slick] could not update the icon of ${file}:`, error);
    }
  }
}
