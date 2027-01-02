// The picture-in-picture window: a small popup sized to the huddle card. The
// page moves and sizes it itself; on desktop the main half also floats it
// above other apps.

import { createValueStore } from '../valueStore.ts';
import {
  PIP_CARD_SIZE,
  pipSize,
  initialPipRect,
  parsePipMemory,
  PIP_MIN_SIZE,
  PIP_MENU_HEIGHT,
  resizePipRect,
  type PipMemory,
  type Size,
  type WindowRect,
} from './windowRect.ts';

const STORAGE_KEY = 'slick-better-huddles:pip-window';
const READY_ATTEMPTS = 40;
const READY_DELAY_MS = 25;

/** Desktop only: floats the window and applies `bounds`; false when the main half can't find it. */
export type FloatPip = (frameName: string, bounds: WindowRect, minimum: Size) => Promise<boolean>;

type ScreenWithOrigin = Screen & { availLeft?: number; availTop?: number };

function screenArea(view: Window): WindowRect {
  const screen = view.screen as ScreenWithOrigin;
  return {
    left: screen.availLeft ?? 0,
    top: screen.availTop ?? 0,
    width: screen.availWidth,
    height: screen.availHeight,
  };
}

export function createPipWindow({
  storage,
  startSize,
  float,
}: {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  startSize?: () => Size;
  float?: FloatPip;
}) {
  const memory = createValueStore(load());
  let current: Window | null = null;
  const layoutSize = () => startSize?.() ?? PIP_CARD_SIZE;
  const preferredSize = () => pipSize(memory.get()?.size, layoutSize());
  function load() {
    try {
      return parsePipMemory(JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null'));
    } catch {
      return null;
    }
  }
  function save(next: PipMemory) {
    memory.set(next);
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      // Losing it only means the next huddle's window opens in the default spot.
      console.warn(
        `[slick] [Better Huddles] couldn't remember the picture-in-picture window: ${(error as Error).message}`,
      );
    }
  }

  // Electron sizes the frameless card by its content. Wayland includes shadows in outerWidth/Height.
  function windowSize(view: Window) {
    return float
      ? { width: view.innerWidth, height: view.innerHeight }
      : { width: view.outerWidth, height: view.outerHeight };
  }

  const original = new WeakMap<Window, WindowRect>();
  function fit(view: Window, panel: 'menu' | 'dialog' | null, attempt = 0) {
    if (view.closed) return;
    current = view;
    // A window that was just opened reports zero sizes for a moment.
    if (!view.innerWidth || !view.innerHeight || !view.outerWidth || !view.outerHeight || !view.screen.availWidth) {
      if (attempt < READY_ATTEMPTS) setTimeout(() => fit(view, panel, attempt + 1), READY_DELAY_MS);
      return;
    }
    const size = windowSize(view);
    const chrome = { width: size.width - view.innerWidth, height: size.height - view.innerHeight };
    const outer = (content: Size) => ({ width: content.width + chrome.width, height: content.height + chrome.height });
    const shown = { left: view.screenX, top: view.screenY, ...size };
    const saved = original.get(view);
    if (panel && !saved) original.set(view, shown);
    if (!panel) original.delete(view);
    const below = panel === 'menu';
    const target = panel
      ? outer({
          width: view.innerWidth,
          height: below ? view.innerHeight + PIP_MENU_HEIGHT : Math.max(view.innerHeight, PIP_MENU_HEIGHT),
        })
      : (saved ?? outer(preferredSize()));
    const rect = resizePipRect(!panel && saved ? saved : shown, target, screenArea(view), below ? 'top' : 'bottom');
    const inPage = () => {
      view.resizeTo(rect.width, rect.height);
      view.moveTo(rect.left, rect.top);
    };
    if (!float) return inPage();
    float(view.name, rect, outer(PIP_MIN_SIZE)).then(
      (found) => found || inPage(),
      (error) => {
        console.warn('[slick] [Better Huddles] the picture-in-picture window could not float:', error);
        inPage();
      },
    );
  }

  return {
    open(opener: Window, frameName: string): Window | null {
      const rect = initialPipRect(memory.get(), screenArea(opener), preferredSize());
      return opener.open(
        'about:blank',
        frameName,
        `popup=yes,left=${rect.left},top=${rect.top},width=${rect.width},height=${rect.height},resizable=yes`,
      );
    },

    fit,

    /** Your own size, when it isn't the chosen layout's. */
    customSize: () => memory.get()?.size,
    subscribe: memory.subscribe,

    /** Back to the chosen layout's size. */
    resetSize({ refit = false } = {}) {
      const panelOpen = !!current && original.delete(current);
      const last = memory.get();
      if (last) save({ left: last.left, bottom: last.bottom });
      if (refit && current && !panelOpen) fit(current, null);
    },

    remember(view: Window) {
      if (view.closed || !view.innerWidth || !view.innerHeight) return;
      const size = { width: view.innerWidth, height: view.innerHeight };
      const layout = layoutSize();
      const custom = size.width !== layout.width || size.height !== layout.height;
      save({ left: view.screenX, bottom: view.screenY + windowSize(view).height, ...(custom && { size }) });
    },
  };
}
