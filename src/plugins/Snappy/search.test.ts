import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fastScore, patchFuzzyMatcher } from './search.ts';

// Slack's FuzzyMatcher, de-minified from the live bundle (module source of `class FuzzyMatcher`).
const SEPARATORS = /[- _'.\u{2019}\u{200b}()/／]/gu;
const CJK = /[ᄀ-ᇿ⺀-⿟぀-ヿ㐀-䶿一-鿿가-힯ｦ-ﾟ]/;
const isCJK = (letter: string) => !!letter && CJK.test(letter);

type Node = any;

class FuzzyMatcher {
  normalizedQuery: string;
  queryNode: Node;
  options: any;
  queryNoSeparators: string;
  fuzzyLimit: number;
  canMatchBeyondWordBoundaries: boolean;
  constructor(query: string, options: any = {}) {
    this.normalizedQuery = query;
    this.queryNode = FuzzyMatcher.queryToLinkedList(query);
    this.options = options;
    this.fuzzyLimit = options.fuzzyLimit ?? Infinity;
    this.queryNoSeparators = query.replace(SEPARATORS, '');
    this.canMatchBeyondWordBoundaries = !!options.matchBeyondWordBoundaries && [...this.queryNoSeparators].length >= 4;
  }
  normalizeAndScore(value: string) {
    const normalized = value.toLowerCase();
    return normalized === this.normalizedQuery ? 0 : this.score(normalized);
  }
  score(e: string): number {
    if (!e) return Infinity;
    const t = e.replace(SEPARATORS, '');
    if (
      this.queryNoSeparators.length > t.length ||
      !FuzzyMatcher.containsAllLetters(e, this.queryNode) ||
      !this.queryNode
    )
      return Infinity;
    const graph = FuzzyMatcher.lettersToGraph(e, this.options);
    if (!graph) return Infinity;
    const found = FuzzyMatcher.searchWordBoundariesOnly(graph, this.queryNode, this.options);
    if (!found) return this.beyondWordBoundaryScore(t);
    const r = FuzzyMatcher.countResult(found);
    return r > this.fuzzyLimit
      ? this.beyondWordBoundaryScore(t)
      : r > 2
        ? Math.min(r, this.beyondWordBoundaryScore(t))
        : r;
  }
  beyondWordBoundaryScore(e: string) {
    return this.canMatchBeyondWordBoundaries && e.includes(this.queryNoSeparators)
      ? Math.min(2, this.fuzzyLimit)
      : Infinity;
  }
  static lettersToGraph(e: string, options: any) {
    const letters = e.split('');
    const first = letters.shift();
    return FuzzyMatcher.lettersToGraphWorker(first, null, letters, [], 0, options);
  }
  static lettersToGraphWorker(e: any, prev: Node, rest: string[], jumps: Node[], index: number, s: any = {}): Node {
    if (!e) return null;
    const node = {
      letter: e,
      ignored: e.match(SEPARATORS),
      next: null,
      prev,
      jumps,
      visited: false,
      index,
      isCJK: isCJK(e),
    };
    if (FuzzyMatcher.shouldAddJump(prev, node, s) && jumps.length < (s.fuzzyJumpLimit || 5)) jumps.push(node);
    const next = FuzzyMatcher.lettersToGraphWorker(rest.shift(), node, rest, jumps, index + 1, s);
    if (next) node.next = next;
    return node;
  }
  static shouldAddJump(e: Node, t: Node, n: any = {}) {
    return (
      !t.ignored && (!e || (!!e.ignored && !t.ignored) || (!!n.fuzzyCJK && (e.isCJK !== t.isCJK || !!t.isCJK)) || false)
    );
  }
  static queryToLinkedList(e: string) {
    if (!e) return null;
    let t = e.split('');
    if (t.length > 1024) t = t.slice(0, 1024);
    return FuzzyMatcher.queryToLinkedListWorker(t, 0);
  }
  static queryToLinkedListWorker(e: string[], t: number): Node {
    if (t >= e.length) return null;
    const n = e[t];
    return {
      letter: n,
      isSeparator: !!(n.match(SEPARATORS) && (t !== 0 || e.length > 1)),
      isSpace: n === ' ',
      next: FuzzyMatcher.queryToLinkedListWorker(e, t + 1),
      index: t,
    };
  }
  static searchWordBoundariesOnly(e: Node, t: Node, n: any = {}) {
    let a = FuzzyMatcher.searchWordBoundariesOnlyWorker(e, t, 0, n);
    if (!a)
      a = e.jumps.reduce(
        (found: Node, r: Node) => (found || r === e ? found : FuzzyMatcher.searchWordBoundariesOnlyWorker(r, t, 1, n)),
        null,
      );
    return a;
  }
  static searchWordBoundariesOnlyWorker(e: Node, t: Node, n: number, a: any = {}): Node {
    let r: Node;
    if (
      !e ||
      !t ||
      (!e.visited && (e.letter === t.letter || (e.ignored && t.isSeparator)) && (r = { node: e, count: n }), !r)
    )
      return null;
    if (!t.next) return r;
    e.visited = true;
    let i = FuzzyMatcher.searchWordBoundariesOnlyWorker(e.next, t.next, 0, a);
    let s = t.next;
    while (s.isSeparator && s.next) s = s.next;
    if (!i)
      i = e.jumps.reduce(
        (found: Node, jump: Node) =>
          found ||
          jump.visited ||
          jump === e ||
          ((a.searchForwardOnly || a.substringsOnly) && jump.index < e.index) ||
          (a.substringsOnly && jump.index > e.index + 2)
            ? found
            : FuzzyMatcher.searchWordBoundariesOnlyWorker(jump, s, 1, a),
        null,
      );
    e.visited = false;
    if (i) {
      r.next = i;
      return r;
    }
    return null;
  }
  static countResult(e: Node): number {
    return e ? e.count + FuzzyMatcher.countResult(e.next) : 0;
  }
  static containsAllLetters(e: string, t: Node) {
    let n = t;
    while (n) {
      if (!(n.isSeparator || e.includes(n.letter))) return false;
      n = n.next;
    }
    return true;
  }
}

const OPTIONS = [
  {},
  { fuzzyLimit: 3, fuzzyJumpLimit: 20, fuzzyCJK: true },
  { fuzzyLimit: 3, fuzzyJumpLimit: 20, fuzzyCJK: true, matchBeyondWordBoundaries: true },
  { fuzzyLimit: 3, fuzzyJumpLimit: 1, fuzzyCJK: true },
  { fuzzyLimit: 3, fuzzyJumpLimit: 20, fuzzyCJK: true, searchForwardOnly: true },
  { fuzzyLimit: 3, fuzzyJumpLimit: 20, fuzzyCJK: true, substringsOnly: true },
  { fuzzyLimit: 0, matchBeyondWordBoundaries: true },
  { fuzzyLimit: NaN, fuzzyJumpLimit: NaN, matchBeyondWordBoundaries: true },
  { fuzzyJumpLimit: 2, searchForwardOnly: true, substringsOnly: true },
];

const ALPHABET = "abcdeab -_'.()/xyz’​／中文あ가é😀";

function seeded(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function randomString(random: () => number, max: number, alphabet = ALPHABET) {
  let out = '';
  const length = Math.floor(random() * max);
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(random() * alphabet.length)];
  return out;
}

test('patched score matches Slack on random queries, candidates and options', () => {
  const original = FuzzyMatcher.prototype.score;
  const restore = patchFuzzyMatcher(FuzzyMatcher);
  assert.ok(restore);
  const patched = FuzzyMatcher.prototype.score;
  assert.notEqual(patched, original);
  const random = seeded(42);
  let fast = 0;
  let compared = 0;
  for (let round = 0; round < 400; round++) {
    const ascii = round % 2 === 0;
    const query = randomString(random, 7, ascii ? "abcdeab -_'.()/xyz" : ALPHABET);
    for (const options of OPTIONS) {
      const matcher = new FuzzyMatcher(query, options);
      for (let i = 0; i < 25; i++) {
        const candidate = randomString(random, 24, ascii ? "abcdeab -_'.()/xyz" : ALPHABET);
        const expected = original.call(matcher, candidate);
        assert.equal(patched.call(matcher, candidate), expected, JSON.stringify({ query, candidate, options }));
        if (typeof fastScore(matcher, candidate) === 'number') fast++;
        compared++;
      }
    }
  }
  assert.ok(fast > compared / 3, `fast path taken ${fast}/${compared}`);
  restore();
  assert.equal(FuzzyMatcher.prototype.score, original);
});

test('hands CJK, non-ASCII, long and non-string candidates to Slack', () => {
  const matcher = new FuzzyMatcher('ab', { fuzzyCJK: true });
  for (const candidate of ['a中b', 'aéb', 'a😀b', 'a’b', 'ab'.repeat(300), 42, null, undefined]) {
    assert.equal(typeof fastScore(matcher, candidate), 'symbol');
  }
  assert.equal(fastScore(matcher, ''), Infinity);
  assert.equal(fastScore(matcher, 'a b'), 1);
});

test('falls back when instance fields are missing or renamed', () => {
  const matcher: any = new FuzzyMatcher('gen', { fuzzyLimit: 3 });
  for (const field of ['queryNoSeparators', 'fuzzyLimit', 'options', 'beyondWordBoundaryScore']) {
    const broken = Object.assign(Object.create(FuzzyMatcher.prototype), matcher, { [field]: undefined });
    assert.equal(typeof fastScore(broken, 'general'), 'symbol', field);
  }
  const renamed = Object.assign(Object.create(FuzzyMatcher.prototype), matcher, {
    queryNode: { char: 'g', isSeparator: false, next: null },
  });
  assert.equal(typeof fastScore(renamed, 'general'), 'symbol');
});

test('refuses to patch when Slack scores differently', () => {
  class Changed extends FuzzyMatcher {
    override score(e: string) {
      const score = super.score(e);
      return score === 1 ? 2 : score;
    }
  }
  const original = Changed.prototype.score;
  assert.equal(patchFuzzyMatcher(Changed), null);
  assert.equal(Changed.prototype.score, original);

  class Flagged extends FuzzyMatcher {
    static override lettersToGraph(e: string, options: any) {
      const graph = FuzzyMatcher.lettersToGraph(e, options);
      if (graph) graph.isCJK = true;
      return graph;
    }
  }
  assert.equal(patchFuzzyMatcher(Flagged), null);
});

test('memoizes normalization only for a single string argument', () => {
  const calls: unknown[] = [];
  const normalize = (value?: unknown) => {
    calls.push(value);
    return String(value).toLowerCase();
  };
  const original = FuzzyMatcher.prototype.normalizeAndScore;
  const restore = patchFuzzyMatcher(FuzzyMatcher, normalize)!;
  calls.length = 0;
  const matcher = new FuzzyMatcher('gen', { fuzzyLimit: 3 });
  assert.equal(matcher.normalizeAndScore('General'), 0);
  assert.equal(matcher.normalizeAndScore('General'), 0);
  assert.equal(matcher.normalizeAndScore('Gen-Eral'), original.call(matcher, 'Gen-Eral'));
  assert.deepEqual(calls, ['General', 'Gen-Eral']);
  (matcher.normalizeAndScore as any)('General', 'extra');
  assert.deepEqual(calls, ['General', 'Gen-Eral']);
  restore();
  assert.equal(FuzzyMatcher.prototype.normalizeAndScore, original);
});

test('leaves normalizeAndScore alone when Slack no longer scores like the memoized copy', () => {
  const original = FuzzyMatcher.prototype.normalizeAndScore;
  FuzzyMatcher.prototype.normalizeAndScore = function (this: any, value: string) {
    return original.call(this, value) + 1;
  };
  const changed = FuzzyMatcher.prototype.normalizeAndScore;
  const restore = patchFuzzyMatcher(FuzzyMatcher, (value?: unknown) => String(value).toLowerCase())!;
  assert.equal(FuzzyMatcher.prototype.normalizeAndScore, changed);
  restore();
  FuzzyMatcher.prototype.normalizeAndScore = original;
});
