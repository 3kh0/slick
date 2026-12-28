// The picture-in-picture window: a small popup sized to the huddle card. The
// page moves and sizes it itself; on desktop the main half also floats it
// above other apps.

import {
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
  let currentCall: PipMemory | null = null;
  const preferredSize = () => pipSize(currentCall, startSize?.());
  function savedPosition() {
    if (currentCall) return currentCall;
    try {
      return parsePipMemory(JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null'));
    } catch {
      return null;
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
    // A window that was just opened reports zero sizes for a moment.
    if (!view.innerWidth || !view.innerHeight || !view.outerWidth || !view.outerHeight || !view.screen.availWidth) {
      if (attempt < READY_ATTEMPTS) setTimeout(() => fit(view, panel, attempt + 1), READY_DELAY_MS);
      return;
    }
    const size = windowSize(view);
    const chrome = { width: size.width - view.innerWidth, height: size.height - view.innerHeight };
    const outer = (content: Size) => ({ width: content.width + chrome.width, height: content.height + chrome.height });
    const current = { left: view.screenX, top: view.screenY, ...size };
    const saved = original.get(view);
    if (panel && !saved) original.set(view, current);
    if (!panel) original.delete(view);
    const below = panel === 'menu';
    const target = panel
      ? outer({
          width: view.innerWidth,
          height: below ? view.innerHeight + PIP_MENU_HEIGHT : Math.max(view.innerHeight, PIP_MENU_HEIGHT),
        })
      : (saved ?? outer(preferredSize()));
    const rect = resizePipRect(!panel && saved ? saved : current, target, screenArea(view), below ? 'top' : 'bottom');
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
      const rect = initialPipRect(savedPosition(), screenArea(opener), preferredSize());
      return opener.open(
        'about:blank',
        frameName,
        `popup=yes,left=${rect.left},top=${rect.top},width=${rect.width},height=${rect.height},resizable=yes`,
      );
    },

    fit,

    resetSize() {
      currentCall = null;
    },

    remember(view: Window) {
      if (view.closed || !view.innerWidth || !view.innerHeight) return;
      const position = { left: view.screenX, bottom: view.screenY + windowSize(view).height };
      currentCall = { ...position, width: view.innerWidth, height: view.innerHeight };
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(position));
      } catch (error) {
        // Losing it only means the next huddle's window opens in the default spot.
        console.warn(
          `[slick] [Better Huddles] couldn't remember the picture-in-picture window: ${(error as Error).message}`,
        );
      }
    },
  };
}
