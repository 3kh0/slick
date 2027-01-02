// Where the picture-in-picture window sits on screen and how big it is. Screen
// coordinates; sizes are the page's, without any browser chrome.

import type { HuddleSettings } from '../meta.ts';

export interface Size {
  width: number;
  height: number;
}

export interface WindowRect extends Size {
  left: number;
  top: number;
}

/** The huddle card on its own: who's talking, and a row of controls. */
export const PIP_CARD_SIZE: Size = { width: 380, height: 102 };
export const PIP_MIN_SIZE: Size = { width: 320, height: 56 };
export const PIP_MENU_HEIGHT = 360;
export const pipSingleRow = ({ width, height }: Size, canHover = false) =>
  (height < PIP_CARD_SIZE.height && (!canHover || width >= 476)) || (width >= 540 && height <= 140);
/** A card too short for its controls shows them on hover, even when `preferred` is off. */
export const pipControlsOnHover = (size: Size, canHover: boolean, preferred: boolean) =>
  canHover && !pipSingleRow(size, canHover) && (preferred || size.height < PIP_CARD_SIZE.height);
const VIDEO_HEIGHT = 240;
export const pipShowsMedia = (height: number) => height >= VIDEO_HEIGHT;

export function pipStartSize(layout: HuddleSettings['pipLayout'], hover = false): Size {
  if (layout === 'bar') return { width: 600, height: 60 };
  if (layout === 'video') return { width: PIP_CARD_SIZE.width, height: VIDEO_HEIGHT };
  return hover ? { width: PIP_CARD_SIZE.width, height: 60 } : PIP_CARD_SIZE;
}

/** Which layout a window of this size turns into. */
export function pipLayoutAt(size: Size, canHover = false): HuddleSettings['pipLayout'] {
  if (pipShowsMedia(size.height)) return 'video';
  return pipSingleRow(size, canHover) ? 'bar' : 'card';
}

/** At larger sizes, use the full stage instead of the four-person preview. */
export const PIP_GRID_SIZE: Size = { width: 640, height: 420 };
const EDGE_GAP = 16;

export const pipShowsGrid = (size: Size) => size.width >= PIP_GRID_SIZE.width && size.height >= PIP_GRID_SIZE.height;

const fit = (value: number, low: number, high: number) => Math.round(Math.max(low, Math.min(value, high)));

export function resizePipRect(
  rect: WindowRect,
  size: Size,
  area: WindowRect,
  anchor: 'bottom' | 'top' = 'bottom',
): WindowRect {
  const width = fit(size.width, 1, area.width);
  const height = fit(size.height, 1, area.height);
  return {
    left: fit(rect.left, area.left, area.left + area.width - width),
    top: fit(anchor === 'top' ? rect.top : rect.top + rect.height - height, area.top, area.top + area.height - height),
    width,
    height,
  };
}

interface PipPosition {
  left: number;
  bottom: number;
}
/** `size` is only there once you've resized it away from the chosen layout's. */
export type PipMemory = PipPosition & { size?: Size };

export function initialPipRect(position: PipPosition | null, area: WindowRect, size: Size = PIP_CARD_SIZE): WindowRect {
  return {
    left: position?.left ?? area.left + area.width - size.width - EDGE_GAP,
    top: (position?.bottom ?? area.top + area.height - EDGE_GAP) - size.height,
    width: size.width,
    height: size.height,
  };
}

export function pipSize(size: Size | null | undefined, initial: Size = PIP_CARD_SIZE): Size {
  if (!size) return initial;
  return {
    width: Math.max(PIP_MIN_SIZE.width, size.width),
    height: Math.max(PIP_MIN_SIZE.height, size.height),
  };
}

// Older versions kept a width and height that could include an open menu; those are ignored.
export function parsePipMemory(saved: unknown): PipMemory | null {
  const { left, bottom, size } = (saved ?? {}) as Partial<PipMemory>;
  if (typeof left !== 'number' || !Number.isFinite(left) || typeof bottom !== 'number' || !Number.isFinite(bottom))
    return null;
  return { left, bottom, ...(isSize(size) && { size: { width: size.width, height: size.height } }) };
}

/** Window names for picture in picture start with this, so the desktop half only touches those. */
export const INK_FRAME_PREFIX = 'slick-huddle-ink-';
export const PIP_FRAME_PREFIX = 'slick-huddle-pip-';
export const AUTO_PIP_FRAME_PREFIX = PIP_FRAME_PREFIX + 'auto-';

export const isPopoutFrameName = (value: unknown): value is string =>
  typeof value === 'string' && /^slick-huddle-(?:[TE][A-Z0-9]+|default)$/.test(value);

export const isPipFrameName = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(PIP_FRAME_PREFIX) && value.length <= 120;

const isDimension = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export const isSize = (value: unknown): value is Size =>
  !!value && isDimension((value as Size).width) && isDimension((value as Size).height);

export const isWindowRect = (value: unknown): value is WindowRect =>
  isSize(value) &&
  Number.isFinite((value as WindowRect).left) &&
  Number.isFinite((value as WindowRect).top) &&
  value.width > 0 &&
  value.height > 0;
