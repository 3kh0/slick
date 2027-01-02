import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type BundleIconDeps = {
  /** Sets the bundle's Finder icon from `file`, or puts its own icon back without one. */
  setIcon(bundle: string, file?: string): Promise<void>;
  /** The custom icon currently on the bundle, or null if it has none. */
  readIcon(bundle: string): Buffer | null;
};

// Kept after use so the updater can put the icon back on the bundle it installs.
export const savedIcon = (dir: string) => path.join(dir, 'bundle-icon.png');
/** Fingerprint of the icon Slick last wrote, to tell it apart from one the user chose later. */
export const iconPrint = (dir: string) => path.join(dir, 'bundle-icon.sha256');

/** Finder keeps a custom icon in the resource fork of a file named "Icon\r". */
export function readFinderIcon(bundle: string): Buffer | null {
  try {
    return fs.readFileSync(path.join(bundle, 'Icon\r', '..namedfork', 'rsrc'));
  } catch {
    return null;
  }
}

const fingerprint = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export function ownsBundleIcon(bundle: string, dir: string, readIcon = readFinderIcon): boolean {
  const data = readIcon(bundle);
  if (!data) return false;
  try {
    return fs.readFileSync(iconPrint(dir), 'utf8').trim() === fingerprint(data);
  } catch {
    return false;
  }
}

export async function syncBundleIcon(bundle: string, png: Buffer | null, dir: string, deps: BundleIconDeps) {
  const saved = savedIcon(dir);
  const previous = fs.existsSync(saved) ? fs.readFileSync(saved) : null;
  if (!png) {
    // Only undo an icon that is still the one Slick wrote, never one the user chose in Finder.
    if (ownsBundleIcon(bundle, dir, deps.readIcon)) await deps.setIcon(bundle);
    fs.rmSync(saved, { force: true });
    fs.rmSync(iconPrint(dir), { force: true });
    return;
  }
  // Nothing new to set. An update drops the icon with the old bundle, which lands in the write below.
  if (previous?.equals(png) && deps.readIcon(bundle)) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(saved, png);
  fs.rmSync(iconPrint(dir), { force: true });
  await deps.setIcon(bundle, saved);
  const written = deps.readIcon(bundle);
  if (written) fs.writeFileSync(iconPrint(dir), fingerprint(written));
}
