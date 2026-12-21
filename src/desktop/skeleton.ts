// Slack's page paints an outline of its layout before the client loads. Remember how that outline looked
// and draw it natively next launch, so it is there as soon as the window is.

import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, View } from 'electron';

export type Block = {
  left: number;
  top: number;
  right: number | null;
  bottom: number;
  width: number | null;
  color: string;
  radius: number;
};
export type Skeleton = { background: string; blocks: Block[] };

const FILE = 'boot-skeleton.json';
const MAX_MS = 5_000;
const COLOR = /^#[0-9a-f]{6}$/;
const size = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 2_000;

/** The page's process sends this, so nothing in it is trusted. */
export function parseSkeleton(value: unknown): Skeleton | null {
  const input = value as Skeleton | null;
  if (!input || typeof input !== 'object' || !COLOR.test(String(input.background))) return null;
  if (!Array.isArray(input.blocks) || !input.blocks.length || input.blocks.length > 4) return null;
  const blocks: Block[] = [];
  for (const block of input.blocks) {
    if (!block || typeof block !== 'object') return null;
    const { left, top, right, bottom, width, color, radius } = block;
    if (![left, top, bottom, radius].every(size) || !COLOR.test(String(color))) return null;
    // Anchored to one side with a width, or stretched between both.
    if (!(size(width) && right === null) && !(size(right) && width === null)) return null;
    blocks.push({ left, top, right, bottom, width, color, radius });
  }
  return { background: input.background, blocks };
}

export function readSkeleton(dir: string): Skeleton | null {
  try {
    return parseSkeleton(JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')));
  } catch {
    return null;
  }
}

export function saveSkeleton(dir: string, value: unknown): void {
  const skeleton = parseSkeleton(value);
  if (!skeleton) return;
  const text = JSON.stringify(skeleton);
  const file = path.join(dir, FILE);
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, text);
    fs.renameSync(`${file}.tmp`, file);
  } catch {}
}

export function placeBlock(block: Block, width: number, height: number) {
  return {
    x: block.left,
    y: block.top,
    width: Math.max(0, block.width ?? width - block.left - (block.right ?? 0)),
    height: Math.max(0, height - block.top - block.bottom),
  };
}

/** Covers the window's page with the outline until the page itself has painted. */
export function drawSkeleton(window: BrowserWindow, skeleton: Skeleton, ViewClass: typeof View): void {
  const cover = new ViewClass();
  cover.setBackgroundColor(skeleton.background);
  // A plain view paints into the window's own layer, under the page's. Setting a blur, even 0, gives it one of its own.
  cover.setBackgroundBlur(0);
  const blocks = skeleton.blocks.map((block) => {
    const view = new ViewClass();
    view.setBackgroundColor(block.color);
    view.setBorderRadius(block.radius);
    cover.addChildView(view);
    return { block, view };
  });
  const place = () => {
    if (window.isDestroyed()) return;
    const { width, height } = window.contentView.getBounds();
    cover.setBounds({ x: 0, y: 0, width, height });
    for (const { block, view } of blocks) view.setBounds(placeBlock(block, width, height));
  };
  place();
  window.contentView.addChildView(cover);
  // Not the window's resize event: a menu bar appearing shrinks the content without one.
  window.contentView.on('bounds-changed', place);

  let done = false;
  const remove = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (window.isDestroyed()) return;
    window.contentView.removeListener('bounds-changed', place);
    window.contentView.removeChildView(cover);
  };
  const timer = setTimeout(remove, MAX_MS);
  // ready-to-show isn't promised for a window that is already visible, so the page reports its own paint.
  window.webContents.ipc.once('slick:painted', remove);
  window.webContents.on('dom-ready', () => {
    // Sign-in and error pages have no such report.
    if (!/^https:\/\/app\.slack\.com\/client(\/|$)/.test(window.webContents.getURL())) remove();
  });
  window.once('closed', remove);
  window.webContents.once('did-fail-load', remove);
  window.webContents.once('render-process-gone', remove);
}
