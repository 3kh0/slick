// Where the huddle's own window was last, and how big.

import { isWindowRect, type WindowRect } from './windowRect.ts';

const STORAGE_KEY = 'slick-better-huddles:popout-window';
const DEFAULT_SIZE = 'width=960,height=720';
const SETTLE_MS = 300;

export function createPopoutMemory(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  function load(): WindowRect | null {
    try {
      const saved: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
      return isWindowRect(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  function save(rect: unknown) {
    if (!isWindowRect(rect)) return;
    const { left, top, width, height } = rect;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ left, top, width, height }));
    } catch (error) {
      // Losing it only means the next huddle's window opens in the default spot.
      console.warn(`[slick] [Better Huddles] couldn't remember the huddle window: ${(error as Error).message}`);
    }
  }

  return {
    save,

    /** For `window.open`. */
    features(): string {
      const saved = load();
      if (!saved) return DEFAULT_SIZE;
      return `left=${saved.left},top=${saved.top},width=${saved.width},height=${saved.height}`;
    },

    /** In a browser the page has to keep track itself; on desktop the main half does. */
    watch(view: Window): () => void {
      let timer: number | undefined;
      const remember = () => {
        view.clearTimeout(timer);
        const fills = view.outerWidth >= view.screen.availWidth && view.outerHeight >= view.screen.availHeight;
        if (fills || view.document.fullscreenElement) return;
        save({ left: view.screenX, top: view.screenY, width: view.innerWidth, height: view.innerHeight });
      };
      // Going full screen passes through other sizes.
      const onResize = () => {
        view.clearTimeout(timer);
        timer = view.setTimeout(remember, SETTLE_MS);
      };
      view.addEventListener('resize', onResize);
      view.addEventListener('pagehide', remember);
      return () => {
        remember();
        view.removeEventListener('resize', onResize);
        view.removeEventListener('pagehide', remember);
      };
    },
  };
}
