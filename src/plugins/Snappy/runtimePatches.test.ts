import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createFastMappedSorter,
  createFastSorter,
  createRuntimeOptimizationPatcher,
  fastBytesToHex,
  patchLinearModelClass,
} from './runtimePatches.ts';
import { pruneDeadSelectorList } from './selectors.ts';

test('fastBytesToHex matches hex encoding across all byte values', () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const expected = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(fastBytesToHex(bytes), expected);
});

test('patchLinearModelClass matches Slack LinearModel read and write scores exactly', () => {
  class LinearModel {
    weights: Record<string, number>;
    constructor(weights: Record<string, number>) {
      this.weights = weights;
    }
    withNonNegativeFeatureWeights() {
      return this;
    }
    _globalWeightForFeature(f: { name: string }) {
      return this.weights[f.name] || 0;
    }
    _weightForFeature(f: { name: string }, source: string | null = null) {
      const ext = f.name === 'USER_IS_EXTERNAL' ? -1 : 0;
      const base = this.weights[f.name] || 0;
      const isWrite = Boolean(source && (source === 'composer_page__destination' || source.startsWith('share')));
      return base + (this.weights[`${isWrite ? 'WRITE' : 'READ'}_${f.name}`] || 0) + ext;
    }
    score(input: { featureList: Array<{ name: string; value?: number }> }, opts: { source?: string | null } = {}) {
      let total = 0;
      for (const f of input.featureList) total += this._weightForFeature(f, opts.source || null) * (f.value || 0);
      return total;
    }
  }

  const weights = {
    RECENCY: 2.5,
    READ_RECENCY: 1.25,
    WRITE_RECENCY: 4.0,
    USER_IS_EXTERNAL: 0.2,
    WRITE_MENTION: 3.5,
  };
  const input = {
    featureList: [
      { name: 'RECENCY', value: 0.8 },
      { name: 'USER_IS_EXTERNAL', value: 1 },
      { name: 'MENTION', value: 2 },
      { name: 'UNKNOWN_FEAT', value: 5 },
    ],
  };

  const baseline = new LinearModel(weights);
  const expectedRead = baseline.score(input);
  const expectedWrite = baseline.score(input, { source: 'share_dialog' });
  const expectedDest = baseline.score(input, { source: 'composer_page__destination' });

  assert.equal(patchLinearModelClass(LinearModel as unknown as { prototype: Record<string, unknown> }), true);

  const patched = new LinearModel(weights);
  assert.equal(patched.score(input), expectedRead);
  assert.equal(patched.score(input, { source: 'share_dialog' }), expectedWrite);
  assert.equal(patched.score(input, { source: 'composer_page__destination' }), expectedDest);
  assert.equal(patched._weightForFeature({ name: 'USER_IS_EXTERNAL' }), -0.8);
});

test('createFastSorter and createFastMappedSorter match Intl.Collator en-US numeric ordering', () => {
  const collator = new Intl.Collator('en-US', { numeric: true });
  let origCalls = 0;
  const orig = (a: unknown, b: unknown) => {
    origCalls++;
    if (a === b) return 0;
    if (!a || !b) return a ? 1 : -1;
    return collator.compare(String(a), String(b));
  };

  let defaultLocale = true;
  const fast = createFastSorter(orig, () => defaultLocale);
  const mapped = createFastMappedSorter(fast);

  const names = ['general', 'announcements', 'random', 'meta', 'announcements', 'hackclub'];
  const fastSorted = names.toSorted(fast);
  assert.equal(origCalls, 0, 'pure lowercase ASCII strings bypass Intl.Collator');
  const origSorted = names.toSorted(orig);
  assert.deepEqual(fastSorted, origSorted);

  // Mixed digits/punctuation/uppercase fall back to Intl.Collator for exactness
  assert.equal(Math.sign(fast('ch2', 'ch10')), -1);
  assert.ok(origCalls > 0);

  // Nested and flat mappedSorter
  const items = [{ meta: { name: 'zeta' } }, { meta: { name: 'alpha' } }, { meta: { name: 'beta' } }];
  assert.deepEqual(
    items.toSorted(mapped('meta.name')).map((x) => x.meta.name),
    ['alpha', 'beta', 'zeta'],
  );

  // Non-en-US locale always delegates to orig
  const before = origCalls;
  defaultLocale = false;
  fast('alpha', 'beta');
  assert.equal(origCalls, before + 1);
});

test('createRuntimeOptimizationPatcher skips telemetry-only schema validation and read-only unread scans', () => {
  let allDone = false;
  const patcher = createRuntimeOptimizationPatcher(() => {
    allDone = true;
  });

  // 1. bytesToHex
  const hexMod: {
    bytesToHex: (b: ArrayLike<number>) => string;
    hexToBytes: () => number[];
    bytesToWords: () => number[];
  } = {
    bytesToHex: () => 'slow',
    hexToBytes: () => [],
    bytesToWords: () => [],
  };
  patcher(hexMod);
  assert.equal(hexMod.bytesToHex([0xde, 0xad, 0xbe, 0xef]), 'deadbeef');

  // 2. schema gate + validateSchema
  const zhM8 = {
    jC: 'tsgo_redux_schema_validate',
    H6: function shouldValidateSchema(id: string) {
      return id !== 'redux-window';
    },
  };
  patcher(zhM8);

  let schemaCalls = 0;
  const ofej = Object.create(null);
  Object.defineProperties(ofej, {
    E: {
      enumerable: true,
      configurable: false,
      get: () =>
        function hasSchema() {
          return true;
        },
    },
    i: {
      enumerable: true,
      configurable: false,
      get: () =>
        function validateSchema() {
          schemaCalls++;
          return false;
        },
    },
  });
  const patchedOfej = (patcher(ofej) as Record<string, any>) ?? ofej;
  assert.equal(patchedOfej.i('redux-channels', {}, { context: 'write' }), true);
  assert.equal(patchedOfej.i('redux-window', {}, { context: 'read' }), true);
  assert.equal(schemaCalls, 0);
  assert.equal(patchedOfej.i('redux-channels', {}, { context: 'read' }), false);
  assert.equal(schemaCalls, 1);

  // 3. getLastReadTs + countUnreadMessages
  const opi6: Record<string, unknown> = {
    _V: function getLastReadTs(_s: unknown, ch: { last_read?: string }) {
      return ch?.last_read;
    },
  };
  for (let i = 0; i < 22; i++) opi6[`k${i}`] = i;
  patcher(opi6);

  let unreadCalls = 0;
  const xhxO = Object.create(null);
  Object.defineProperty(xhxO, 'b', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: function countUnreadMessages() {
      unreadCalls++;
      return { unreadCnt: 1, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0 };
    },
  });
  const patchedXhxO = (patcher(xhxO) as Record<string, any>) ?? xhxO;

  // All messages <= last_read and no thread_broadcast -> short-circuit!
  assert.deepEqual(
    patchedXhxO.b(
      {},
      {
        channel: { id: 'C1', last_read: '1700000100.000000' },
        messages: [{ ts: '1700000050.000000' }, { ts: '1700000100.000000' }],
      },
    ),
    { unreadCnt: 0, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0 },
  );
  assert.equal(unreadCalls, 0);

  // Message newer than last_read -> delegates to original
  assert.deepEqual(
    patchedXhxO.b(
      {},
      {
        channel: { id: 'C1', last_read: '1700000100.000000' },
        messages: [{ ts: '1700000200.000000' }],
      },
    ),
    { unreadCnt: 1, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0 },
  );
  assert.equal(unreadCalls, 1);
  assert.equal(allDone, false);
});

test('pruneDeadSelectorList strips dead platform/direction/refresh rules while keeping live ones', () => {
  const flags = { pruneSlack6: true, pruneRtl: true, pruneWindowChrome: true };
  assert.equal(pruneDeadSelectorList('.use-slack6-visual-refresh .foo', flags), '.__slick_dead__');
  assert.equal(pruneDeadSelectorList('.live, .use-slack6-visual-refresh .foo', flags), '.live');
  assert.equal(pruneDeadSelectorList('[dir="rtl"] .bar', flags), '.__slick_dead__');
  assert.equal(
    pruneDeadSelectorList('window-chrome[data-version]:has(+ .p-client_container > .p-client)', flags),
    '.__slick_dead__',
  );
  assert.equal(pruneDeadSelectorList('.normal-rule', flags), null);
});
