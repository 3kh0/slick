// An exact, allocation-light FuzzyMatcher.prototype.score for ASCII
// candidates. Slack's version builds a linked node per character (with a regex
// match each) on every call; anything this can't prove identical goes to it.

type Score = (this: unknown, candidate: unknown, ...rest: unknown[]) => unknown;
type Normalize = (value?: unknown) => unknown;

export type FuzzyMatcherClass = {
  prototype: { score?: unknown; normalizeAndScore?: unknown };
  lettersToGraph?: unknown;
};

type Matcher = {
  queryNode?: unknown;
  queryNoSeparators?: unknown;
  fuzzyLimit?: unknown;
  options?: unknown;
  normalizedQuery?: unknown;
  beyondWordBoundaryScore?: unknown;
  score?: unknown;
};

type Query = { length: number; letters: string[]; codes: Uint16Array; separators: Uint8Array; skip: Int32Array };

type Search = {
  candidate: string;
  query: Query;
  visited: Uint8Array;
  jumps: number[];
  forward: boolean;
  substrings: boolean;
};

const SEPARATORS = /[- _'.\u{2019}\u{200b}()/／]/gu;
// Slack's graph recursion is one frame per character; keep far from its stack limit.
const MAX_CANDIDATE = 512;
const MAX_QUERY = 1024;

const isAsciiSeparator = (code: number) =>
  code === 32 || code === 45 || code === 95 || code === 39 || code === 46 || code === 40 || code === 41 || code === 47;

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const queries = new WeakMap<object, Query | null>();

function flattenQuery(head: object): Query | null {
  if (queries.has(head)) return queries.get(head)!;
  const letters: string[] = [];
  const flags: number[] = [];
  let query: Query | null = null;
  let node: unknown = head;
  for (; node; node = (node as Record<string, unknown>).next) {
    if (!object(node) || letters.length >= MAX_QUERY) break;
    const { letter, isSeparator } = node;
    if (typeof letter !== 'string' || letter.length !== 1 || typeof isSeparator !== 'boolean') break;
    letters.push(letter);
    flags.push(isSeparator ? 1 : 0);
  }
  if (!node && letters.length) {
    const length = letters.length;
    const skip = new Int32Array(length);
    for (let i = 0; i < length - 1; i++) {
      let next = i + 1;
      while (next < length - 1 && flags[next]) next++;
      skip[i] = next;
    }
    const codes = Uint16Array.from(letters, (letter) => letter.charCodeAt(0));
    query = { length, letters, codes, separators: Uint8Array.from(flags), skip };
  }
  queries.set(head, query);
  return query;
}

// searchWordBoundariesOnlyWorker over indices: the summed jump count, or -1 for no path.
function search(state: Search, at: number, letter: number, count: number): number {
  const { query, visited } = state;
  if (at >= state.candidate.length || letter >= query.length || visited[at]) return -1;
  const code = state.candidate.charCodeAt(at);
  if (code !== query.codes[letter] && !(query.separators[letter] && isAsciiSeparator(code))) return -1;
  if (letter === query.length - 1) return count;
  visited[at] = 1;
  let rest = search(state, at + 1, letter + 1, 0);
  if (rest < 0) {
    const next = query.skip[letter];
    for (const jump of state.jumps) {
      if (visited[jump] || jump === at) continue;
      if ((state.forward && jump < at) || (state.substrings && jump > at + 2)) continue;
      rest = search(state, jump, next, 1);
      if (rest >= 0) break;
    }
  }
  visited[at] = 0;
  return rest < 0 ? -1 : count + rest;
}

const BAIL = Symbol('bail');
let spareVisited: Uint8Array | null = new Uint8Array(MAX_CANDIDATE);

export function fastScore(matcher: Matcher, candidate: unknown): number | typeof BAIL {
  if (typeof candidate !== 'string' || candidate.length > MAX_CANDIDATE) return BAIL;
  if (!candidate) return Infinity;
  const { queryNode, queryNoSeparators, fuzzyLimit, options } = matcher;
  if (typeof queryNoSeparators !== 'string' || typeof fuzzyLimit !== 'number') return BAIL;
  if (!object(options) || typeof matcher.beyondWordBoundaryScore !== 'function') return BAIL;
  if (queryNode !== null && !object(queryNode)) return BAIL;
  const limit = options.fuzzyJumpLimit || 5;
  if (typeof limit !== 'number') return BAIL;

  if (queryNoSeparators.length > candidate.length || !queryNode) return Infinity;
  const query = flattenQuery(queryNode);
  if (!query) return BAIL;
  // containsAllLetters, which Slack checks before looking at any character.
  for (let i = 0; i < query.length; i++) {
    if (!query.separators[i] && !candidate.includes(query.letters[i])) return Infinity;
  }

  const jumps: number[] = [];
  let letters = 0;
  let previousSeparator = true;
  for (let i = 0; i < candidate.length; i++) {
    const code = candidate.charCodeAt(i);
    // Slack's CJK and non-ASCII separator handling stay with Slack.
    if (code >= 0x80) return BAIL;
    const separator = isAsciiSeparator(code);
    if (!separator) {
      letters++;
      if (previousSeparator && jumps.length < limit) jumps.push(i);
    }
    previousSeparator = separator;
  }
  if (queryNoSeparators.length > letters) return Infinity;

  // Every search leaves its marks cleared, so one buffer serves all calls that don't overlap.
  const visited = spareVisited ?? new Uint8Array(MAX_CANDIDATE);
  spareVisited = null;
  const state: Search = {
    candidate,
    query,
    visited,
    jumps,
    forward: !!(options.searchForwardOnly || options.substringsOnly),
    substrings: !!options.substringsOnly,
  };
  let result = -1;
  try {
    result = search(state, 0, 0, 0);
    for (let i = 0; result < 0 && i < jumps.length; i++) if (jumps[i] !== 0) result = search(state, jumps[i], 0, 1);
    spareVisited = visited;
  } catch (error) {
    visited.fill(0);
    spareVisited = visited;
    throw error;
  }

  if (result < 0 || result > fuzzyLimit) return beyond(matcher, candidate);
  return result > 2 ? Math.min(result, beyond(matcher, candidate)) : result;
}

const beyond = (matcher: Matcher, candidate: string) =>
  (matcher.beyondWordBoundaryScore as Score).call(matcher, candidate.replace(SEPARATORS, '')) as number;

const asciiProbe = String.fromCharCode(...Array.from({ length: 128 }, (_, i) => i));

// Slack's per-character flags must match the ASCII rules fastScore assumes.
function asciiAgrees(FuzzyMatcher: FuzzyMatcherClass): boolean {
  if (typeof FuzzyMatcher.lettersToGraph !== 'function') return false;
  let node: unknown = FuzzyMatcher.lettersToGraph(asciiProbe, { fuzzyCJK: true });
  for (let code = 0; code < 128; code++, node = (node as Record<string, unknown>).next) {
    if (!object(node) || node.letter !== asciiProbe[code]) return false;
    if (!!node.ignored !== isAsciiSeparator(code) || node.isCJK) return false;
  }
  return !node;
}

const CANDIDATES = [
  'general',
  'random',
  'dev-ops',
  'team_alpha-beta',
  'a.b.c',
  "o'brien",
  'hello world (test)',
  'x/y/z',
  'abcabcabc',
  'announcements-and-news',
  'zz top',
  'gen',
  '-lead',
  'trail-',
  'a--b__c..d',
];
const QUERIES = [
  'g',
  'gen',
  'genrl',
  'd-o',
  'dev ops',
  'tab',
  'abc',
  'cab',
  '-',
  'a b',
  "o'b",
  'hwt',
  'ann',
  'aan',
  'z',
];
const OPTIONS = [
  {},
  { fuzzyLimit: 3, fuzzyJumpLimit: 20, fuzzyCJK: true },
  { fuzzyLimit: 3, fuzzyJumpLimit: 20, fuzzyCJK: true, matchBeyondWordBoundaries: true },
  { fuzzyLimit: 3, fuzzyJumpLimit: 1, fuzzyCJK: true },
  { fuzzyLimit: 3, searchForwardOnly: true },
  { fuzzyLimit: 3, substringsOnly: true },
];

function agrees(FuzzyMatcher: FuzzyMatcherClass, original: Score): boolean {
  const Matcher = FuzzyMatcher as unknown as new (query: string, options: object) => Matcher;
  for (const options of OPTIONS) {
    for (const query of QUERIES) {
      const matcher = new Matcher(query, options);
      for (const candidate of CANDIDATES) {
        if (fastScore(matcher, candidate) !== original.call(matcher, candidate)) return false;
      }
    }
  }
  return true;
}

/** Replace FuzzyMatcher scoring after checking Slack still scores like this; returns a restore, or null. */
export function patchFuzzyMatcher(FuzzyMatcher: FuzzyMatcherClass, normalize?: Normalize): (() => void) | null {
  const proto = FuzzyMatcher.prototype;
  const original = proto.score;
  if (typeof original !== 'function') return null;
  try {
    if (!asciiAgrees(FuzzyMatcher) || !agrees(FuzzyMatcher, original as Score)) return null;
  } catch {
    return null;
  }

  const score = function score(this: unknown, candidate: unknown, ...rest: unknown[]) {
    if (!rest.length && object(this)) {
      const result = fastScore(this, candidate);
      if (result !== BAIL) return result;
    }
    return (original as Score).call(this, candidate, ...rest);
  };
  proto.score = score;

  const normalizeAndScore = memoizedNormalizeAndScore(FuzzyMatcher, normalize);
  return () => {
    if (proto.score === score) proto.score = original;
    normalizeAndScore?.();
  };
}

const NORMALIZED_LIMIT = 8192;
const NORMALIZE_CANDIDATES = [...CANDIDATES, 'General', 'GÉNÉRAL', 'Général', 'Dev-Ops', 'ＡＢＣ', 'naïve café'];

function normalizeAgrees(FuzzyMatcher: FuzzyMatcherClass, original: Score, normalize: Normalize): boolean {
  const Matcher = FuzzyMatcher as unknown as new (query: string, options: object) => Matcher;
  for (const options of OPTIONS) {
    for (const query of [...QUERIES, 'general', 'GEN', 'cafe']) {
      const matcher = new Matcher(query, options);
      for (const candidate of NORMALIZE_CANDIDATES) {
        const normalized = normalize(candidate);
        const ours = normalized === matcher.normalizedQuery ? 0 : (matcher.score as Score).call(matcher, normalized);
        if (!Object.is(ours, original.call(matcher, candidate))) return false;
      }
    }
  }
  return true;
}

// normalizeAndScore normalizes the same candidate names on every keystroke.
function memoizedNormalizeAndScore(FuzzyMatcher: FuzzyMatcherClass, normalize?: Normalize) {
  const proto = FuzzyMatcher.prototype;
  const original = proto.normalizeAndScore;
  if (typeof original !== 'function' || typeof normalize !== 'function') return null;
  try {
    if (!normalizeAgrees(FuzzyMatcher, original as Score, normalize)) return null;
  } catch {
    return null;
  }
  const cache = new Map<string, unknown>();
  const normalizeAndScore = function normalizeAndScore(this: Matcher, value: unknown, ...rest: unknown[]) {
    if (rest.length || typeof value !== 'string' || typeof this?.score !== 'function') {
      return (original as Score).call(this, value, ...rest);
    }
    let normalized = cache.get(value);
    if (normalized === undefined) {
      normalized = normalize(value);
      if (cache.size >= NORMALIZED_LIMIT) cache.clear();
      cache.set(value, normalized);
    }
    return normalized === this.normalizedQuery ? 0 : this.score(normalized);
  };
  proto.normalizeAndScore = normalizeAndScore;
  return () => {
    if (proto.normalizeAndScore === normalizeAndScore) proto.normalizeAndScore = original;
  };
}
