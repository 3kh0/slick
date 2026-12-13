import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNativePerfGatePatcher } from './nativePerfGates.ts';
import { suppressTelemetryObservers } from './telemetryObserver.ts';
import { installModalBodyTrapKeep, installViewportMetricsCache } from './layoutCache.ts';

test('createNativePerfGatePatcher patches verified Slack perf gates and invokes onMatched once', () => {
  let matched = 0;
  const patcher = createNativePerfGatePatcher(() => {
    matched++;
  });

  const toggles = {
    OverlayPortalRoot: 'overlay_portal_root',
    HuddlesLazyMediaRuntime: 'huddles_lazy_media_runtime',
    VirtualListPerfFixes: 'virtual_list_perf_fixes',
  };

  function shouldUseVirtualListPerfFixes() {
    return false;
  }
  function shouldUseOverlayPortalRoot() {
    return false;
  }
  function getHuddleRuntimeLoadTiming() {
    return 'boot';
  }
  function unrelatedFlag() {
    return 'keep';
  }

  const ns = {};
  Object.defineProperties(ns, {
    Rb: { enumerable: true, get: () => toggles },
    gu: { enumerable: true, get: () => shouldUseVirtualListPerfFixes },
    nb: { enumerable: true, get: () => shouldUseOverlayPortalRoot },
    Hq: { enumerable: true, get: () => getHuddleRuntimeLoadTiming },
    zz: { enumerable: true, get: () => unrelatedFlag },
  });

  // Unrelated modules are untouched.
  assert.equal(patcher({ foo: () => false }), undefined);
  assert.equal(matched, 0);

  const patched = patcher(ns);
  assert.ok(patched);
  assert.equal(matched, 1);
  assert.equal(patched.gu(), true);
  assert.equal(patched.nb(), true);
  assert.equal(patched.Hq(), 'on_demand');
  assert.equal(patched.zz(), 'keep');
  assert.equal(patched.gu.name, 'shouldUseVirtualListPerfFixes');
});

test('suppressTelemetryObservers filters telemetry-only entry types while keeping navigation/longtask', () => {
  const seen: PerformanceObserverInit[] = [];
  const prev = globalThis.PerformanceObserver;
  class FakePO {
    observe(opts: PerformanceObserverInit) {
      seen.push(opts);
    }
  }
  (globalThis as any).PerformanceObserver = FakePO;
  try {
    suppressTelemetryObservers();
    const po = new (globalThis as any).PerformanceObserver();
    po.observe({ type: 'long-animation-frame', buffered: true });
    po.observe({ type: 'event', buffered: true });
    po.observe({ type: 'longtask', buffered: true });
    po.observe({ entryTypes: ['layout-shift', 'paint', 'resource'] });
    assert.deepEqual(seen, [{ type: 'longtask', buffered: true }, { entryTypes: ['paint'] }]);
  } finally {
    (globalThis as any).PerformanceObserver = prev;
  }
});

test('installViewportMetricsCache caches reads and invalidates on resize and scroll', () => {
  let width = 1200;
  let height = 800;
  let scrollY = 0;
  let widthReads = 0;
  const listeners = new Map<string, Set<() => void>>();

  const fakeWin: any = {
    addEventListener(type: string, fn: () => void) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    scrollTo() {},
    scrollBy() {},
    scroll() {},
  };
  Object.defineProperties(fakeWin, {
    innerWidth: {
      configurable: true,
      enumerable: true,
      get: () => {
        widthReads++;
        return width;
      },
    },
    innerHeight: { configurable: true, enumerable: true, get: () => height },
    pageYOffset: { configurable: true, enumerable: true, get: () => scrollY },
    scrollY: { configurable: true, enumerable: true, get: () => scrollY },
  });

  installViewportMetricsCache(fakeWin);
  assert.equal(fakeWin.innerWidth, 1200);
  assert.equal(fakeWin.innerWidth, 1200);
  assert.equal(widthReads, 1);

  width = 1000;
  for (const fn of listeners.get('resize') ?? []) fn();
  assert.equal(fakeWin.innerWidth, 1000);
  assert.equal(widthReads, 2);

  // Also ensure installModalBodyTrapKeep is safe to call when Node is absent.
  assert.doesNotThrow(() => installModalBodyTrapKeep());
});
