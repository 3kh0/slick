// Suppress telemetry-only PerformanceObserver subscriptions (LoAF, INP/event,
// CLS, LCP, resource timing) before Slack loads web-vitals. Keeps navigation,
// paint, longtask, mark, and measure intact for DevTools and benchmarks.

const BLOCKED_TYPES = new Set([
  'long-animation-frame',
  'event',
  'first-input',
  'layout-shift',
  'largest-contentful-paint',
  'resource',
  'visibility-state',
]);

let installed = false;

export function suppressTelemetryObservers(): void {
  if (installed) return;
  const PO = globalThis.PerformanceObserver;
  if (!PO?.prototype?.observe) return;
  installed = true;

  const originalObserve = PO.prototype.observe;
  PO.prototype.observe = function slickObserve(this: PerformanceObserver, options?: PerformanceObserverInit) {
    if (!options || typeof options !== 'object') {
      return Reflect.apply(originalObserve, this, arguments);
    }
    if (typeof options.type === 'string') {
      if (BLOCKED_TYPES.has(options.type)) return;
      return Reflect.apply(originalObserve, this, arguments);
    }
    if (Array.isArray(options.entryTypes)) {
      const kept = options.entryTypes.filter((t) => !BLOCKED_TYPES.has(t));
      if (kept.length === 0) return;
      if (kept.length !== options.entryTypes.length) {
        return originalObserve.call(this, { ...options, entryTypes: kept });
      }
    }
    return Reflect.apply(originalObserve, this, arguments);
  };
}
