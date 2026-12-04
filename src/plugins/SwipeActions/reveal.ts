import type { Look } from './actions.ts';
import type { Side } from './engine.ts';

const ROW_CLASS = 'slick-swipe-active';
const BG_CLASS = 'slick-swipe-bg';
const SETTLE_MS = 320;
const KIT = '.c-message_kit__background, .c-message_kit__hover';

// Some rows start with hidden aria-label spans; slide the child holding the message.
export function rowContent(row: HTMLElement): HTMLElement | null {
  for (const child of Array.from(row.children)) {
    if (child.classList.contains(BG_CLASS)) continue;
    if (child.matches(KIT) || child.querySelector(KIT)) return child as HTMLElement;
  }
  return null;
}

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICONS: Record<string, string> = {
  reply: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  bookmark: svg('<path d="M6 3.5h12v17l-6-4.2-6 4.2z"/>'),
  check: svg('<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  unread: svg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/>'),
  forward: svg('<path d="M15 4l5 5-5 5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  link: svg(
    '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  ),
  copy: svg(
    '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  ),
  clock: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M5 3 2 6M19 3l3 3"/>'),
  emoji: svg(
    '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
  ),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
  pin: svg('<path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z"/>'),
  bell: svg('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  open: svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  clear: svg(
    '<path d="M10 20h10"/><path d="m4.6 15.6 9-9a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8L10 20H8.4z"/><path d="m9 11 4 4"/>',
  ),
  bolt: svg('<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>'),
};

export const REVEAL_CSS = `
.${ROW_CLASS} { overflow: hidden !important; }
.${ROW_CLASS} .c-message_actions__container,
.${ROW_CLASS} [class*="activity_row_content__actions__"] { visibility: hidden !important; }
.${BG_CLASS} {
  position: absolute;
  inset: 0;
  pointer-events: none;
  --p: 0;
  --c: #616061;
  color: var(--c);
  background: color-mix(in srgb, var(--c) calc(14% + var(--p) * 36%), var(--slick-swipe-base, transparent));
  transition: background-color 120ms linear;
}
.${BG_CLASS}.armed { background: var(--c); color: #fff; }
.${BG_CLASS}.leaving { opacity: 0; transition: opacity var(--settle, 260ms) ease-out; }
.${BG_CLASS} > span {
  position: absolute;
  top: 0;
  bottom: 0;
  width: var(--w, 0px);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  container-type: size;
}
.${BG_CLASS}[data-side='1'] > span { left: 0; }
.${BG_CLASS}[data-side='-1'] > span { right: 0; }
.${BG_CLASS} i {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  max-width: calc(100% - 12px);
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  transform: scale(calc(0.8 + var(--p) * 0.2));
  opacity: calc(0.35 + var(--p) * 0.65);
  transition: transform 160ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.${BG_CLASS} b {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: break-word;
  font-weight: inherit;
}
.${BG_CLASS} svg { flex: none; }
.${BG_CLASS}.armed i { transform: scale(1.08); }
@container (max-height: 60px) {
  .${BG_CLASS} i { flex-direction: row; gap: 6px; font-size: 12px; }
  .${BG_CLASS} b { display: block; min-width: 0; white-space: nowrap; text-overflow: ellipsis; }
}
@container (max-width: 64px) {
  .${BG_CLASS} b { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .${BG_CLASS} i, .${BG_CLASS}.leaving { transition: none; }
}
`;

type Parts = { bg: HTMLElement; label: HTMLElement; content: HTMLElement; key: string };

export class Reveal {
  private parts = new Map<HTMLElement, Parts>();
  private timers = new Map<HTMLElement, number>();

  constructor(private readonly reducedMotion: () => boolean) {}

  start(row: HTMLElement): void {
    const content = rowContent(row);
    if (!content) return;
    this.finish(row);
    const doc = row.ownerDocument;
    const bg = doc.createElement('div');
    bg.className = BG_CLASS;
    bg.setAttribute('aria-hidden', 'true');
    const label = doc.createElement('span');
    bg.append(label);
    bg.style.setProperty('--slick-swipe-base', opaqueBackground(row));
    content.style.setProperty('transition', 'none');
    content.style.setProperty('background-color', opaqueBackground(row));
    row.prepend(bg);
    row.classList.add(ROW_CLASS);
    this.parts.set(row, { bg, label, content, key: '' });
  }

  move(row: HTMLElement, offset: number, side: Side, progress: number, armed: boolean, look: Look, text: string): void {
    const parts = this.parts.get(row);
    if (!parts) return;
    const { bg, label, content } = parts;
    const key = `${side}|${look.icon}|${text}`;
    if (parts.key !== key) {
      parts.key = key;
      const doc = row.ownerDocument;
      const icon = new DOMParser().parseFromString(ICONS[look.icon] ?? ICONS.bolt, 'image/svg+xml');
      const name = doc.createElement('b');
      name.textContent = text;
      const inner = doc.createElement('i');
      inner.append(doc.importNode(icon.documentElement, true), name);
      label.replaceChildren(inner);
      bg.dataset.side = String(side);
      bg.style.setProperty('--c', look.color);
    }
    bg.style.setProperty('--p', Math.min(1, progress).toFixed(3));
    bg.style.setProperty('--w', `${Math.abs(offset).toFixed(1)}px`);
    bg.classList.toggle('armed', armed);
    content.style.setProperty('transform', `translateX(${offset.toFixed(2)}px)`);
  }

  end(row: HTMLElement): void {
    const parts = this.parts.get(row);
    if (!parts) return;
    const { bg, content } = parts;
    const ms = this.reducedMotion() ? 0 : SETTLE_MS;
    content.style.setProperty('transition', ms ? `transform ${ms}ms cubic-bezier(0.34, 1.32, 0.64, 1)` : 'none');
    content.style.setProperty('transform', 'translateX(0px)');
    bg.style.setProperty('--settle', `${Math.round(ms * 0.8)}ms`);
    bg.classList.add('leaving');
    const win = row.ownerDocument.defaultView ?? window;
    win.clearTimeout(this.timers.get(row));
    this.timers.set(
      row,
      win.setTimeout(() => this.finish(row), ms + 40),
    );
  }

  finish(row: HTMLElement): void {
    (row.ownerDocument.defaultView ?? window).clearTimeout(this.timers.get(row));
    this.timers.delete(row);
    const parts = this.parts.get(row);
    if (!parts) return;
    this.parts.delete(row);
    parts.bg.remove();
    const { style } = parts.content;
    for (const name of ['transition', 'transform', 'background-color']) style.removeProperty(name);
    if (!style.length) parts.content.removeAttribute('style');
    row.classList.remove(ROW_CLASS);
  }

  dispose(): void {
    for (const row of this.parts.keys()) this.finish(row);
  }
}

function opaqueBackground(row: HTMLElement): string {
  const fallback = 'var(--dt_color-base-pry, #fff)';
  const win = row.ownerDocument.defaultView;
  if (!win) return fallback;
  for (let el: Element | null = row; el; el = el.parentElement) {
    const color = win.getComputedStyle(el).backgroundColor;
    if (color && color !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return fallback;
}
