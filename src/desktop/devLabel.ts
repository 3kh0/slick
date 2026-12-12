export type Rgb = [number, number, number];

const DARK: Rgb = [24, 24, 24];
const HAZARD: Rgb = [255, 204, 0];
const TAPE = 6;
const STRIPE = 8;

// Only scripts/desktop.ts sets SLICK_HOT; Flatpak and distro builds also run unpackaged.
export function devLabel(packaged: boolean, env: NodeJS.ProcessEnv = process.env): string | null {
  return packaged || !env.SLICK_HOT ? null : env.SLICK_DEV_LABEL?.trim() || null;
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function oklchToRgb(l: number, c: number, hue: number): Rgb {
  const a = c * Math.cos((hue * Math.PI) / 180);
  const b = c * Math.sin((hue * Math.PI) / 180);
  const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
  return linear.map((x) => {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  }) as Rgb;
}

// Same lightness and chroma for every hue, so no branch gets a washed-out or murky colour.
export function labelColor(label: string): Rgb {
  return oklchToRgb(0.72, 0.14, hash(label) % 360);
}

export function labelTitle(label: string, title: string): string {
  const prefix = `[${label}] `;
  return title.startsWith(prefix) ? title : prefix + title;
}

export function labelWindow(window: Electron.BrowserWindow, label: string, platform: NodeJS.Platform): void {
  const prefix = `[${label}] `;
  const setTitle = window.setTitle.bind(window);
  const getTitle = window.getTitle.bind(window);
  // Slack looks windows up by getTitle(), so only the native title carries the label.
  window.getTitle = () => {
    const title = getTitle();
    return title.startsWith(prefix) ? title.slice(prefix.length) : title;
  };
  window.setTitle = (title) => setTitle(labelTitle(label, title));
  window.setTitle(getTitle());
  window.on('page-title-updated', (event, title) => {
    event.preventDefault();
    window.setTitle(title);
  });
  const css = labelCss(label, platform);
  window.webContents.on('dom-ready', () => void window.webContents.insertCSS(css).catch(() => {}));
}

const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;

// A strip of hazard tape along the top edge, with the branch beside the macOS traffic lights.
export function labelCss(label: string, platform: NodeJS.Platform): string {
  const rgb = labelColor(label);
  return `
html::before, html::after {
  position: fixed;
  z-index: 2147483647;
  pointer-events: none;
}
html::before {
  content: '';
  inset: 0 0 auto;
  height: ${TAPE}px;
  background: repeating-linear-gradient(-45deg, ${css(HAZARD)} 0 ${STRIPE}px, ${css(DARK)} ${STRIPE}px ${STRIPE * 2}px);
}
html::after {
  content: ${JSON.stringify(label)} / '';
  top: 10px;
  left: ${platform === 'darwin' ? 84 : 56}px;
  max-width: clamp(72px, 12vw, 160px);
  overflow: hidden;
  padding: 0 7px;
  border-radius: 5px;
  background: color-mix(in srgb, ${css(rgb)} 22%, #141414);
  color: color-mix(in srgb, ${css(rgb)} 65%, white);
  font: 600 11px/18px ui-monospace, monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`;
}

// Recolours the grey dev tile (BGRA) in the label colour, with hazard tape across the bottom-right corner.
export function tintIcon(bitmap: Uint8Array, width: number, height: number, label: string): Uint8Array {
  const color = labelColor(label);
  const out = new Uint8Array(bitmap);
  const size = Math.min(width, height);
  const tapeLo = size * 1.43;
  const tapeHi = size * 1.62;
  const stripe = size * 0.06;
  const edge = size * 0.012;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (bitmap[i + 3] === 0) continue;
      const v = Math.min(1, (bitmap[i] + bitmap[i + 1] + bitmap[i + 2]) / (3 * 240));
      const d = x + y;
      const onTape = d > tapeLo && d < tapeHi;
      const onEdge = onTape && (d < tapeLo + edge || d > tapeHi - edge);
      const base = !onTape ? color : onEdge || Math.floor(x / stripe) % 2 === 0 ? DARK : HAZARD;
      for (let c = 0; c < 3; c++) out[i + 2 - c] = Math.round(DARK[c] * (1 - v) + base[c] * v);
    }
  }
  return out;
}

// The tile without its transparent margin and drop shadow, for platforms whose icons are full-bleed.
export function tileBounds(bitmap: Uint8Array, width: number, height: number) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (bitmap[(y * width + x) * 4 + 3] < 250) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0
    ? { x: 0, y: 0, width, height }
    : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
