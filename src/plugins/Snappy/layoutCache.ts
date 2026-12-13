// Avoid forced synchronous layouts from Slack's hottest read paths:
// 1. Viewport metrics (`innerWidth`, `innerHeight`, `pageYOffset`, `scrollY`)
//    are read inside Popover.getBoundaries() immediately after DOM writes,
//    forcing full style+layout flushes even though Slack is a fixed viewport.
// 2. Slack's `useInteractiveElements` puts its own state array in `useCallback`
//    deps (triggering a redundant second rAF pass after every state update)
//    and checks `el.offsetHeight > 0` (forcing full layout) instead of
//    `el.checkVisibility()`.

import { patchExportFunction } from '../../app/slack/webpack.ts';

let viewportInstalled = false;

export function installViewportMetricsCache(win: Window = window): void {
  if (viewportInstalled) return;
  viewportInstalled = true;

  const iwDesc = Object.getOwnPropertyDescriptor(win, 'innerWidth');
  const ihDesc = Object.getOwnPropertyDescriptor(win, 'innerHeight');
  const pyDesc = Object.getOwnPropertyDescriptor(win, 'pageYOffset');
  const syDesc = Object.getOwnPropertyDescriptor(win, 'scrollY');

  let cachedW = -1;
  let cachedH = -1;
  let cachedY = -1;

  const invalidateSize = () => {
    cachedW = -1;
    cachedH = -1;
  };
  const invalidateScroll = () => {
    cachedY = -1;
  };

  win.addEventListener('resize', invalidateSize, { capture: true, passive: true });
  win.visualViewport?.addEventListener('resize', invalidateSize, { passive: true });
  win.addEventListener('scroll', invalidateScroll, { capture: true, passive: true });

  for (const method of ['scrollTo', 'scrollBy', 'scroll'] as const) {
    const orig = win[method];
    if (typeof orig === 'function') {
      try {
        (win as any)[method] = function slickScroll(this: Window) {
          cachedY = -1;
          return Reflect.apply(orig, this, arguments);
        };
      } catch {}
    }
  }

  if (iwDesc?.configurable && iwDesc.get) {
    const getW = iwDesc.get;
    Object.defineProperty(win, 'innerWidth', {
      configurable: true,
      enumerable: iwDesc.enumerable ?? true,
      get() {
        if (cachedW < 0) cachedW = Reflect.apply(getW, win, []);
        return cachedW;
      },
    });
  }

  if (ihDesc?.configurable && ihDesc.get) {
    const getH = ihDesc.get;
    Object.defineProperty(win, 'innerHeight', {
      configurable: true,
      enumerable: ihDesc.enumerable ?? true,
      get() {
        if (cachedH < 0) cachedH = Reflect.apply(getH, win, []);
        return cachedH;
      },
    });
  }

  const getY = pyDesc?.get ?? syDesc?.get;
  if (getY) {
    const readY = () => {
      if (cachedY < 0) cachedY = Reflect.apply(getY, win, []);
      return cachedY;
    };
    if (pyDesc?.configurable) {
      Object.defineProperty(win, 'pageYOffset', {
        configurable: true,
        enumerable: pyDesc.enumerable ?? true,
        get: readY,
      });
    }
    if (syDesc?.configurable) {
      Object.defineProperty(win, 'scrollY', {
        configurable: true,
        enumerable: syDesc.enumerable ?? true,
        get: readY,
      });
    }
  }
}

const EMPTY: Element[] = [];

function isElementVisible(el: Element): boolean {
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
  }
  return (el as HTMLElement).offsetHeight > 0;
}

function isWithinAriaHidden(el: Element, root: Element): boolean {
  const hidden = el.closest('[aria-hidden="true"]');
  return hidden !== null && (hidden === root || root.contains(hidden));
}

let modalTrapInstalled = false;

// react-modal prepends and removes <div data-react-modal-body-trap> before
// .p-client_container on every modal open/close, shifting .p-client_container's
// sibling index and triggering Blink's allDescendantsMightBeInvalid on <body>
// (~5,000 elements restyled per open and per close). Keeping the trap mounted
// with tabindex="-1" matches react-modal's own `keepBodyTrap` code path.
export function installModalBodyTrapKeep(): void {
  if (modalTrapInstalled) return;
  const NodeCtor = globalThis.Node;
  const origRemoveChild = NodeCtor?.prototype?.removeChild;
  if (typeof origRemoveChild !== 'function') return;
  modalTrapInstalled = true;

  NodeCtor.prototype.removeChild = function slickRemoveChild<T extends Node>(this: Node, child: T): T {
    if (
      child &&
      child.nodeType === 1 &&
      (child as unknown as Element).hasAttribute('data-react-modal-body-trap') &&
      this === document.body
    ) {
      (child as unknown as Element).setAttribute('tabindex', '-1');
      return child;
    }
    return origRemoveChild.call(this, child) as T;
  };
}

let interactivePatched = false;

export function installInteractiveElementsOptimization(): void {
  if (interactivePatched) return;
  interactivePatched = true;

  const stop = patchExportFunction('useInteractiveElements', (original) => {
    stop();
    return function slickUseInteractiveElements(
      containerRef: { current: Element | null },
      selector: string,
      dep1?: unknown,
      dep2?: unknown,
    ) {
      const R = (globalThis as any).React;
      if (!R?.useRef || !R?.useState || !R?.useEffect || !R?.useCallback) {
        return original(containerRef, selector, dep1, dep2);
      }

      const rafRef = R.useRef(undefined as number | undefined);
      const winRef = R.useRef(undefined as Window | undefined);
      const [elements, setElements] = R.useState(EMPTY) as [Element[], (next: Element[]) => void];
      const latestRef = R.useRef(elements) as { current: Element[] };
      latestRef.current = elements;

      const schedule = R.useCallback(() => {
        if (rafRef.current !== undefined) return;
        const root = containerRef?.current;
        const win = root?.ownerDocument?.defaultView ?? window;
        winRef.current = win;
        rafRef.current = win.requestAnimationFrame(() => {
          rafRef.current = undefined;
          const el = containerRef?.current;
          if (!el) return;
          const nodes = el.querySelectorAll(selector);
          const next: Element[] = [];
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (isElementVisible(node) && !isWithinAriaHidden(node, el)) next.push(node);
          }
          const prev = latestRef.current;
          if (prev.length === next.length && prev.every((item, idx) => item === next[idx])) return;
          setElements(next.length ? next : EMPTY);
        });
      }, [containerRef, selector]);

      if (elements.length === 0) schedule();
      R.useEffect(schedule, [schedule, dep1, dep2]);
      R.useEffect(() => {
        return () => {
          if (rafRef.current !== undefined) {
            (winRef.current ?? window).cancelAnimationFrame(rafRef.current);
            rafRef.current = undefined;
          }
        };
      }, []);

      return elements;
    };
  });
}
