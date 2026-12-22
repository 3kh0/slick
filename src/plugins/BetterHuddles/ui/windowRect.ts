// Where the picture-in-picture window sits on screen and how big it is. Screen
// coordinates; sizes are the page's, without any browser chrome.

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
export const pipSingleRow = ({ width, height }: Size) =>
  height < PIP_CARD_SIZE.height || (width >= 540 && height <= 140);
export const pipShowsMedia = (height: number) => height >= 240;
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

export interface PipMemory extends Size {
  left: number;
  bottom: number;
}

/** Start at the last size and position, or in the bottom-right of Slack's screen. */
export function initialPipRect(memory: PipMemory | null, area: WindowRect): WindowRect {
  if (!memory)
    return {
      left: area.left + area.width - PIP_CARD_SIZE.width - EDGE_GAP,
      top: area.top + area.height - PIP_CARD_SIZE.height - EDGE_GAP,
      ...PIP_CARD_SIZE,
    };
  const size = pipSize(memory);
  return { left: memory.left, top: memory.bottom - size.height, ...size };
}

export function pipSize(memory: PipMemory | null): Size {
  if (!memory) return PIP_CARD_SIZE;
  return {
    width: Math.max(PIP_MIN_SIZE.width, memory.width),
    height: Math.max(PIP_MIN_SIZE.height, memory.height),
  };
}

// Older versions persisted the size too. Each new huddle starts compact.
export function parsePipMemory(saved: unknown): PipMemory | null {
  const { left, bottom } = (saved ?? {}) as Partial<PipMemory>;
  if (typeof left !== 'number' || !Number.isFinite(left) || typeof bottom !== 'number' || !Number.isFinite(bottom))
    return null;
  return { left, bottom, ...PIP_CARD_SIZE };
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
