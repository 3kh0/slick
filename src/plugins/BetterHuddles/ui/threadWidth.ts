export const DEFAULT_THREAD_WIDTH = 400;
const MIN_THREAD_WIDTH = 300;
const MIN_STAGE_WIDTH = 280;
/** Below this, the thread covers the stage instead of sitting beside it. */
export const NARROW_WINDOW_WIDTH = MIN_THREAD_WIDTH + MIN_STAGE_WIDTH + 40;

/** Keeps the thread readable and leaves the stage room for at least one tile. */
export function clampThreadWidth(width: number, windowWidth: number): number {
  const max = Math.max(MIN_THREAD_WIDTH, windowWidth - MIN_STAGE_WIDTH);
  return Math.round(Math.min(Math.max(width, MIN_THREAD_WIDTH), max));
}

export function parseThreadWidth(value: unknown): number {
  const width = Number(value);
  return Number.isFinite(width) && width > 0 ? Math.max(width, MIN_THREAD_WIDTH) : DEFAULT_THREAD_WIDTH;
}
