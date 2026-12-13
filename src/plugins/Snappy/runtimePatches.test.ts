import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createFastMappedSorter,
  createFastSorter,
  createMemoizedNormalizer,
  createRuntimeOptimizationPatcher,
  fastBytesToHex,
  patchFuzzyMatcherClass,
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

test('createMemoizedNormalizer caches repeated string lookups and bounds size', () => {
  let calls = 0;
  const orig = (v?: unknown) => {
    calls++;
    return typeof v === 'string' ? v.trim().toLowerCase() : '';
  };
  const memo = createMemoizedNormalizer(orig, 3);
  assert.equal(memo('  Hack Club '), 'hack club');
  assert.equal(memo('  Hack Club '), 'hack club');
  assert.equal(calls, 1);
  assert.equal(memo(null), '');
  assert.equal(calls, 2);
  memo('a');
  memo('b');
  memo('c'); // triggers clear before insert
  memo('  Hack Club ');
  assert.equal(calls, 6);
});

test('createRuntimeOptimizationPatcher quiets verbose desktop logger while keeping warn/error', () => {
  const patcher = createRuntimeOptimizationPatcher();
  let infoCalls = 0;
  let actionCalls = 0;
  let debugCalls = 0;
  let warnCalls = 0;
  let errorCalls = 0;
  const mod = Object.create(null);
  Object.defineProperties(mod, {
    XM: {
      enumerable: true,
      configurable: false,
      value: function getLogLevel() {
        return 'info';
      },
    },
    pq: {
      enumerable: true,
      configurable: false,
      get: () =>
        function info() {
          infoCalls++;
        },
    },
    XI: {
      enumerable: true,
      configurable: false,
      get: () =>
        function action() {
          actionCalls++;
        },
    },
    Yz: {
      enumerable: true,
      configurable: false,
      get: () =>
        function debug() {
          debugCalls++;
        },
    },
    ln: {
      enumerable: true,
      configurable: false,
      get: () => function timeStamp() {},
    },
    H1: {
      enumerable: true,
      configurable: false,
      get: () => function devHint() {},
    },
    R8: {
      enumerable: true,
      configurable: false,
      get: () =>
        function warn() {
          warnCalls++;
        },
    },
    z3: {
      enumerable: true,
      configurable: false,
      get: () =>
        function error() {
          errorCalls++;
          return 'err';
        },
    },
  });
  const patched = (patcher(mod) as Record<string, any>) ?? mod;
  patched.pq('LABEL', 'msg');
  patched.XI('CTX', 'act');
  patched.Yz('DBG', 'msg');
  patched.R8('w');
  assert.equal(patched.z3('e'), 'err');
  assert.equal(infoCalls, 0);
  assert.equal(actionCalls, 0);
  assert.equal(debugCalls, 0);
  assert.equal(warnCalls, 1);
  assert.equal(errorCalls, 1);
});

test('patchFuzzyMatcherClass matches Slack FuzzyMatcher scores identically across 500 fuzz cases', () => {
  const SEP = /[- _'.\u{2019}\u{200b}()/\uFF0F]/gu;
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  function hasAtLeastGraphemes(e: string, t: number) {
    const it = seg.segment(e)[Symbol.iterator]();
    for (let i = 0; i < t; i++) if (it.next().done) return false;
    return true;
  }

  function makeFuzzyClass() {
    class FuzzyMatcher {
      normalizedQuery: string;
      queryNode: any;
      options: any;
      queryNoSeparators: string;
      fuzzyLimit: number;
      canMatchBeyondWordBoundaries: boolean;
      constructor(e: string, t: any = {}) {
        this.normalizedQuery = e;
        this.queryNode = FuzzyMatcher.queryToLinkedList(this.normalizedQuery);
        this.options = t;
        this.fuzzyLimit = this.options.fuzzyLimit ?? Infinity;
        this.queryNoSeparators = this.normalizedQuery.replace(SEP, '');
        this.canMatchBeyondWordBoundaries =
          !!this.options.matchBeyondWordBoundaries && hasAtLeastGraphemes(this.queryNoSeparators, 4);
      }
      normalizeAndScore(e: string) {
        return e === this.normalizedQuery ? 0 : this.score(e);
      }
      score(e: string): number {
        if (!e) return Infinity;
        const t = e.replace(SEP, '');
        if (
          this.queryNoSeparators.length > t.length ||
          !FuzzyMatcher.containsAllLetters(e, this.queryNode) ||
          !this.queryNode
        )
          return Infinity;
        const n = FuzzyMatcher.lettersToGraph(e, this.options);
        if (!n) return Infinity;
        const a = FuzzyMatcher.searchWordBoundariesOnly(n, this.queryNode, this.options);
        if (!a) return this.beyondWordBoundaryScore(t);
        const i = FuzzyMatcher.countResult(a);
        return i > this.fuzzyLimit
          ? this.beyondWordBoundaryScore(t)
          : i > 2
            ? Math.min(i, this.beyondWordBoundaryScore(t))
            : i;
      }
      beyondWordBoundaryScore(e: string) {
        return this.canMatchBeyondWordBoundaries && e.includes(this.queryNoSeparators)
          ? Math.min(2, this.fuzzyLimit)
          : Infinity;
      }
      static lettersToGraph(e: string, t: any) {
        const n = e.split('');
        const a = n.shift();
        return FuzzyMatcher.lettersToGraphWorker(a, null, n, [], 0, t);
      }
      static lettersToGraphWorker(e: string | undefined, t: any, n: string[], i: any[], r: number, s: any = {}): any {
        if (!e) return null;
        const l = FuzzyMatcher.makeLetterNode(e, t, i, r, false);
        if (FuzzyMatcher.shouldAddJump(t, l, s)) {
          const lim = s.fuzzyJumpLimit || 5;
          if (i.length < lim) i.push(l);
        }
        const d = FuzzyMatcher.lettersToGraphWorker(n.shift(), l, n, i, r + 1, s);
        if (d) l.next = d;
        return l;
      }
      static shouldAddJump(e: any, t: any, n: any = {}) {
        return (
          !t.ignored && (!e || (!!e.ignored && !t.ignored) || (!!n.fuzzyCJK && (e.isCJK !== t.isCJK || !!t.isCJK)))
        );
      }
      static makeLetterNode(e: string, t: any, n: any[], a: number, i: boolean) {
        return { letter: e, ignored: e.match(SEP), next: null, prev: t, jumps: n, visited: false, index: a, isCJK: i };
      }
      static queryToLinkedList(e: string) {
        if (!e) return null;
        let t = e.split('');
        if (t.length > 1024) t = t.slice(0, 1024);
        return FuzzyMatcher.queryToLinkedListWorker(t, 0);
      }
      static queryToLinkedListWorker(e: string[], t: number): any {
        if (t >= e.length) return null;
        const n = e[t];
        const a = !!(n.match(SEP) && (0 !== t || e.length > 1));
        return {
          letter: n,
          isSeparator: a,
          isSpace: n === ' ',
          next: FuzzyMatcher.queryToLinkedListWorker(e, t + 1),
          index: t,
        };
      }
      static searchWordBoundariesOnly(e: any, t: any, n: any = {}) {
        let a = FuzzyMatcher.searchWordBoundariesOnlyWorker(e, t, 0, n);
        if (!a)
          a = e.jumps.reduce(
            (acc: any, i: any) => (acc || i === e ? acc : FuzzyMatcher.searchWordBoundariesOnlyWorker(i, t, 1, n)),
            null,
          );
        return a;
      }
      static searchWordBoundariesOnlyWorker(e: any, t: any, n: number, a: any = {}): any {
        let i: any;
        if (!e || !t) return null;
        if (!e.visited && (e.letter === t.letter || (e.ignored && t.isSeparator))) i = { node: e, count: n };
        if (!i) return null;
        if (!t.next) return i;
        e.visited = true;
        let r = FuzzyMatcher.searchWordBoundariesOnlyWorker(e.next, t.next, 0, a);
        let s = t.next;
        while (s.isSeparator && s.next) s = s.next;
        if (!r) {
          r = e.jumps.reduce(
            (acc: any, node: any) =>
              acc ||
              node.visited ||
              node === e ||
              ((a.searchForwardOnly || a.substringsOnly) && node.index < e.index) ||
              (a.substringsOnly && node.index > e.index + 2)
                ? acc
                : FuzzyMatcher.searchWordBoundariesOnlyWorker(node, s, 1, a),
            null,
          );
        }
        e.visited = false;
        if (r) {
          i.next = r;
          return i;
        }
        return null;
      }
      static countResult(e: any): number {
        return e ? e.count + FuzzyMatcher.countResult(e.next) : 0;
      }
      static containsAllLetters(e: string, t: any) {
        let n = t;
        while (n) {
          if (!n.isSeparator && !e.includes(n.letter)) return false;
          n = n.next;
        }
        return true;
      }
    }
    return FuzzyMatcher;
  }

  const RefMatcher = makeFuzzyClass();
  const FastMatcher = makeFuzzyClass();
  assert.equal(patchFuzzyMatcherClass(FastMatcher as unknown as { prototype: Record<string, unknown> }), true);

  const optionSets = [
    {},
    { fuzzyCJK: true },
    { searchForwardOnly: true, fuzzyCJK: true },
    { substringsOnly: true },
    { matchBeyondWordBoundaries: true, fuzzyCJK: true },
    { matchBeyondWordBoundaries: true, fuzzyLimit: 1 },
    { matchBeyondWordBoundaries: true, fuzzyLimit: 0 },
    { fuzzyJumpLimit: 2 },
    { fuzzyJumpLimit: 8, searchForwardOnly: true, matchBeyondWordBoundaries: true },
  ];

  // Deterministic PRNG for 500 fuzz cases covering edge cases + realistic Slack channel/user names
  let seed = 0x1337c0de;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const alphabet = "abceghlnorst- _./()'";
  const randStr = (min: number, max: number) => {
    const len = min + Math.floor(rand() * (max - min + 1));
    let s = '';
    for (let i = 0; i < len; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
    return s;
  };

  const fixedCases: Array<[string, string]> = [
    ['', 'general'],
    [' ', 'general chat'],
    ['-', '-general-'],
    ['g', 'general'],
    ['gen', 'general-announcements'],
    ['hc', 'hack-club'],
    ['ch', 'hack-club'],
    ['a-b-', 'alpha-beta-gamma'],
    ['--ab--', 'xx-alpha-beta'],
    ['club', 'hackclub'],
    ['club', 'hack-club-hq'],
    ['lounge', 'general-lounge-chat'],
    ['abc', 'a-b-c-d-e-f-g'],
    ['a b', 'alpha  beta'],
    ['xyz', 'abc'],
  ];

  for (const opts of optionSets) {
    for (const [q, c] of fixedCases) {
      const ref = new RefMatcher(q, opts);
      const fast = new FastMatcher(q, opts);
      assert.equal(
        fast.score(c),
        ref.score(c),
        `fixed mismatch q=${JSON.stringify(q)} c=${JSON.stringify(c)} opts=${JSON.stringify(opts)}`,
      );
    }
  }

  for (let i = 0; i < 500; i++) {
    const opts = optionSets[i % optionSets.length];
    const c = randStr(0, 28);
    const q =
      rand() < 0.5 && c.length > 0
        ? c.slice(Math.floor(rand() * c.length), Math.floor(rand() * c.length) + 6)
        : randStr(0, 7);
    const ref = new RefMatcher(q, opts);
    const fast = new FastMatcher(q, opts);
    assert.equal(
      fast.score(c),
      ref.score(c),
      `fuzz #${i} mismatch q=${JSON.stringify(q)} c=${JSON.stringify(c)} opts=${JSON.stringify(opts)}`,
    );
  }
});

test('createRuntimeOptimizationPatcher disables telemetry AutoTracer cleanly', () => {
  const patcher = createRuntimeOptimizationPatcher();
  class AutoTracer {
    enabled = false;
    enable() {
      this.enabled = true;
    }
    isTracingType() {
      return this.enabled;
    }
    markPhase() {}
  }
  const instance = new AutoTracer();
  patcher({ LI: instance });
  instance.enable();
  assert.equal(instance.enabled, false);
  assert.equal(instance.isTracingType(), false);
});
