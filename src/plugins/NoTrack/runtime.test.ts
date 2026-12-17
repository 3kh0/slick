import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAutoTracer, setQuietLogs, stopAutoTracer } from './runtime.ts';

class AutoTracer {
  enabled = false;
  logger: unknown;
  enable({ logger }: { logger: unknown }) {
    this.logger = logger;
    this.enabled = true;
  }
  isTracingType() {
    return this.enabled;
  }
  start() {
    return this.enabled ? {} : undefined;
  }
}

test('disables an enabled AutoTracer and restores it', () => {
  const tracer = new AutoTracer();
  tracer.enable({ logger: 'a' });
  assert.ok(isAutoTracer(tracer));
  const restore = stopAutoTracer(tracer)!;
  assert.equal(tracer.enabled, false);
  assert.equal(tracer.start(), undefined);
  restore();
  assert.equal(tracer.enabled, true);
  assert.equal(Object.hasOwn(tracer, 'enable'), false);
});

test('defers enable() while stopped and replays it on restore', () => {
  const tracer = new AutoTracer();
  const restore = stopAutoTracer(tracer)!;
  tracer.enable({ logger: 'late' });
  assert.equal(tracer.enabled, false);
  restore();
  assert.equal(tracer.enabled, true);
  assert.equal(tracer.logger, 'late');
});

test('leaves a never-enabled tracer off and ignores changed shapes', () => {
  const tracer = new AutoTracer();
  stopAutoTracer(tracer)!();
  assert.equal(tracer.enabled, false);
  assert.equal(stopAutoTracer({ enabled: true, enable() {} }), null);
  assert.equal(isAutoTracer({ enabled: true }), false);
});

function storage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

test('sets and clears its own log level override', () => {
  const store = storage();
  setQuietLogs(store, true);
  assert.equal(store.getItem('log_level_override'), 'warn');
  setQuietLogs(store, true);
  setQuietLogs(store, false);
  assert.equal(store.map.size, 0);
});

test("leaves the user's own log level override alone", () => {
  const store = storage({ log_level_override: 'debug' });
  setQuietLogs(store, true);
  setQuietLogs(store, false);
  assert.deepEqual([...store.map], [['log_level_override', 'debug']]);

  const changed = storage();
  setQuietLogs(changed, true);
  changed.setItem('log_level_override', 'info');
  setQuietLogs(changed, false);
  assert.deepEqual([...changed.map], [['log_level_override', 'info']]);
});

test('survives unavailable storage', () => {
  const broken = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {},
    removeItem() {},
  };
  assert.doesNotThrow(() => setQuietLogs(broken, true));
});
