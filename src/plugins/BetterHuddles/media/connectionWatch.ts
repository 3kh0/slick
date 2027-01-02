const OFFLINE_MS = 1000;
const SILENT_MS = 2000;
// Long enough for a short drop to pick up where it left off.
const RESUME_MS = 2500;
// The browser can wrongly stay "offline", so data that keeps coming wins.
const FLOWING_REPORTS = 3;

/**
 * Notices a lost connection within seconds; Chime on its own can take half a minute.
 * `reconnect` runs when the network is back but nothing arrives.
 */
export function createConnectionWatch(onChange: (interrupted: boolean) => void, reconnect: () => void = () => {}) {
  let interrupted = false;
  let restarting = false;
  let offline = false;
  let offlineTimer: ReturnType<typeof setTimeout> | undefined;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;
  let bytes = 0;
  let lastData = 0;
  let flowing = 0;

  const report = (next: boolean) => {
    if (next === interrupted) return;
    interrupted = next;
    onChange(next);
  };
  const setOnline = () => {
    clearTimeout(offlineTimer);
    offline = false;
  };

  return {
    offline() {
      clearTimeout(offlineTimer);
      clearTimeout(resumeTimer);
      flowing = 0;
      offlineTimer = setTimeout(() => {
        offline = true;
        report(true);
      }, OFFLINE_MS);
    },
    online() {
      setOnline();
      clearTimeout(resumeTimer);
      const before = bytes;
      resumeTimer = setTimeout(() => {
        if (lastData && bytes === before && !restarting) reconnect();
      }, RESUME_MS);
    },
    /** Everything received so far, about once a second. */
    received(total: number) {
      const now = Date.now();
      if (total === bytes) {
        flowing = 0;
        if (lastData && now - lastData >= SILENT_MS) report(true);
        return;
      }
      bytes = total;
      lastData = now;
      if (++flowing >= FLOWING_REPORTS) setOnline();
      if (!offline && !restarting) report(false);
    },
    restarting() {
      restarting = true;
      report(true);
    },
    started() {
      restarting = false;
      setOnline();
      lastData = 0;
      report(false);
    },
    interrupted: () => interrupted,
    stop() {
      clearTimeout(offlineTimer);
      clearTimeout(resumeTimer);
    },
  };
}

/** Everything the call's connections have received, or undefined when the browser doesn't say. */
export function receivedBytes(stats: Iterable<{ type: string; bytesReceived?: number }>): number | undefined {
  let total: number | undefined;
  for (const { type, bytesReceived } of stats)
    if (type === 'candidate-pair' && bytesReceived !== undefined) total = (total ?? 0) + bytesReceived;
  return total;
}
