// Runs in Slack's page (isolated world): reports how its boot outline looks, for the next launch.

type Rgba = [number, number, number, number];

export function parseColor(text: string): Rgba | null {
  const parts = /^rgba?\(([^)]+)\)$/
    .exec(text)?.[1]
    .split(/[\s,/]+/)
    .map(Number);
  if (!parts || parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return null;
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

/** `top` over an opaque `under`, as #rrggbb. */
export function blend(top: Rgba, under: Rgba): string {
  const channel = (i: number) => Math.round(top[i] * top[3] + under[i] * (1 - top[3]));
  return `#${[0, 1, 2].map((i) => channel(i).toString(16).padStart(2, '0')).join('')}`;
}

export function captureSkeleton(doc: Document, zoom: number): unknown {
  const root = doc.querySelector('.p-client_container_placeholder');
  const view = doc.defaultView;
  if (!root || !view) return null;
  const color = (element: Element) => parseColor(view.getComputedStyle(element).backgroundColor);
  let base = color(root);
  const theme = root.querySelector('.p-client_container_placeholder--theme-background');
  const over = theme && color(theme);
  if (over && over[3] > 0) base = over[3] === 1 ? over : base;
  if (!base || base[3] !== 1) return null;
  // The page measures in zoomed pixels, the window in its own.
  const px = (length: number) => Math.round(length * zoom);
  const blocks = [];
  for (const name of ['sidebar', 'content']) {
    const element = root.querySelector(`.p-client_container_placeholder--${name}`);
    const fill = element && color(element);
    if (!element || !fill) return null;
    const rect = element.getBoundingClientRect();
    const stretched = name === 'content';
    blocks.push({
      left: px(rect.left),
      top: px(rect.top),
      right: stretched ? px(view.innerWidth - rect.right) : null,
      bottom: px(view.innerHeight - rect.bottom),
      width: stretched ? null : px(rect.width),
      color: blend(fill, base),
      radius: 0,
    });
  }
  return { background: blend(base, base), blocks };
}
