type AutoTracer = { enabled?: unknown; enable?: unknown; isTracingType?: unknown; start?: unknown };

export const isAutoTracer = (value: unknown): value is AutoTracer =>
  typeof value === 'object' && value !== null && value.constructor?.name === 'AutoTracer';

/**
 * Turn off Slack's AutoTracer through its own `enabled` flag, which every
 * method checks and which is false until Slack enables it during boot.
 */
export function stopAutoTracer(tracer: AutoTracer): (() => void) | null {
  const { enable } = tracer;
  if (typeof tracer.enabled !== 'boolean' || typeof enable !== 'function') return null;
  if (typeof tracer.isTracingType !== 'function' || typeof tracer.start !== 'function') return null;
  if (Object.hasOwn(tracer, 'enable')) return null;

  const wasEnabled = tracer.enabled;
  let enableArgs: unknown[] | null = null;
  const deferEnable = (...args: unknown[]) => {
    enableArgs = args;
  };
  Object.defineProperty(tracer, 'enable', { value: deferEnable, configurable: true, writable: true });
  tracer.enabled = false;

  return () => {
    if (tracer.enable !== deferEnable) return;
    delete tracer.enable;
    if (tracer.enabled !== false) return;
    if (enableArgs) Reflect.apply(enable, tracer, enableArgs);
    else if (wasEnabled) tracer.enabled = true;
  };
}

// Slack's logger reads this once at startup; "warn" keeps warnings and errors.
const LOG_LEVEL = 'log_level_override';
const OWNED = 'slick:NoTrack:logLevel';
const QUIET = 'warn';

/** Set or clear Slack's persisted log level, leaving one the user chose alone. */
export function setQuietLogs(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, quiet: boolean) {
  try {
    const current = storage.getItem(LOG_LEVEL);
    const owned = storage.getItem(OWNED) === QUIET;
    if (quiet) {
      if (current !== null) return;
      storage.setItem(LOG_LEVEL, QUIET);
      storage.setItem(OWNED, QUIET);
      return;
    }
    if (!owned) return;
    if (current === QUIET) storage.removeItem(LOG_LEVEL);
    storage.removeItem(OWNED);
  } catch {
    // Storage can be unavailable; Slack then logs as it always does.
  }
}
