export interface Zoom {
  scale: number;
  /** How far the picture is moved, as a fraction of the tile. */
  x: number;
  y: number;
}

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 5;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value)) || 0;

/** Moves the picture, never past its edges. */
export function pan({ scale, x, y }: Zoom, dx: number, dy: number): Zoom {
  const limit = (scale - 1) / 2;
  return { scale, x: clamp(x + dx, limit), y: clamp(y + dy, limit) };
}

/** Zooms by `factor`, keeping what's under the pointer still. The pointer is measured from the tile's middle. */
export function zoomAt(zoom: Zoom, factor: number, pointerX: number, pointerY: number): Zoom {
  const scale = Math.max(1, Math.min(MAX_SCALE, zoom.scale * factor));
  if (scale < 1.01) return NO_ZOOM;
  const change = 1 - scale / zoom.scale;
  return pan({ ...zoom, scale }, (pointerX - zoom.x) * change, (pointerY - zoom.y) * change);
}

/** One wheel event's zoom: pinches send small steps, a mouse wheel large ones. */
export function wheelFactor({ deltaY, deltaMode }: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaY;
  return Math.exp(-Math.max(-25, Math.min(25, pixels)) * 0.01);
}
