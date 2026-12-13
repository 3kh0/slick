// Structural runtime optimizations for Slack's hottest JS loops, applied via
// webpack export patching without hardcoded module IDs or dynamic code eval.

import { patchModuleByExportName } from '../../app/slack/webpack.ts';

const HEX: readonly string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

type WeightCache = { read: Record<string, number>; write: Record<string, number> };
const linearWeightCache = new WeakMap<Record<string, number>, WeightCache>();

function getLinearWeightTables(weights: Record<string, number>): WeightCache {
  let tables = linearWeightCache.get(weights);
  if (tables) return tables;
  const read: Record<string, number> = Object.create(null);
  const write: Record<string, number> = Object.create(null);
  const names = new Set<string>(['USER_IS_EXTERNAL']);
  for (const key in weights) {
    if (!Object.hasOwn(weights, key)) continue;
    if (key.startsWith('READ_')) names.add(key.slice(5));
    else if (key.startsWith('WRITE_')) names.add(key.slice(6));
    else names.add(key);
  }
  for (const name of names) {
    const base = (weights[name] || 0) + (name === 'USER_IS_EXTERNAL' ? -1 : 0);
    read[name] = base + (weights[`READ_${name}`] || 0);
    write[name] = base + (weights[`WRITE_${name}`] || 0);
  }
  tables = { read, write };
  linearWeightCache.set(weights, tables);
  return tables;
}

function isWriteSource(source: string | null | undefined): boolean {
  return Boolean(source && (source === 'composer_page__destination' || source.startsWith('share')));
}

/**
 * Slack's `LinearModel._weightForFeature` allocates `` `${i?"WRITE":"READ"}_${e.name}` ``
 * and runs `startsWith('share')` on every feature of every Quick Switcher candidate.
 * Precomputing flat read/write lookup tables per `weights` object gives identical scores
 * with zero per-feature string allocations.
 */
export function patchLinearModelClass(ctor: { prototype?: Record<string, unknown> }): boolean {
  const proto = ctor?.prototype;
  if (
    !proto ||
    typeof proto._weightForFeature !== 'function' ||
    typeof proto._globalWeightForFeature !== 'function' ||
    typeof proto.score !== 'function' ||
    typeof proto.withNonNegativeFeatureWeights !== 'function'
  ) {
    return false;
  }
  const origScore = proto.score as (
    this: { weights: Record<string, number> },
    input: { featureList: Array<{ name: string; value?: number; valueOrNull?: number }> },
    opts?: { source?: string | null },
  ) => number;
  if ((origScore as { __slickFast?: boolean }).__slickFast) return true;

  proto._weightForFeature = function slickWeightForFeature(
    this: { weights: Record<string, number> },
    feature: { name: string },
    source: string | null = null,
  ): number {
    const tables = getLinearWeightTables(this.weights);
    const table = isWriteSource(source) ? tables.write : tables.read;
    const cached = table[feature.name];
    if (cached !== undefined) return cached;
    return feature.name === 'USER_IS_EXTERNAL' ? -1 : 0;
  };
  (proto._weightForFeature as { __slickFast?: boolean }).__slickFast = true;

  proto.score = function slickScore(
    this: { weights: Record<string, number> },
    input: { featureList: Array<{ name: string; value?: number; valueOrNull?: number }> },
    opts: { source?: string | null } = {},
  ): number {
    const list = input?.featureList;
    if (!list?.length) return 0;
    const tables = getLinearWeightTables(this.weights);
    const table = isWriteSource(opts?.source) ? tables.write : tables.read;
    let total = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const w = table[f.name] ?? (f.name === 'USER_IS_EXTERNAL' ? -1 : 0);
      if (w === 0) continue;
      // Match Slack's `a.W0(f)`: value ?? valueOrNull ?? 0; fall back to original if shape differs.
      const v = typeof f.value === 'number' ? f.value : typeof f.valueOrNull === 'number' ? f.valueOrNull : undefined;
      if (v === undefined) return origScore.call(this, input, opts);
      total += w * v;
    }
    return total;
  };
  (proto.score as { __slickFast?: boolean }).__slickFast = true;
  return true;
}

export function fastBytesToHex(bytes: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i] & 255];
  return out;
}

function isPureLowerAscii(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 97 || c > 122) return false;
  }
  return true;
}

export function createFastSorter(
  origSorter: (a: unknown, b: unknown) => number,
  isDefaultLocale: () => boolean,
): (a: unknown, b: unknown) => number {
  return function slickSorter(a: unknown, b: unknown): number {
    if (a === b) return 0;
    if (!a || !b) return a ? 1 : -1;
    if (isDefaultLocale() && isPureLowerAscii(a) && isPureLowerAscii(b)) {
      return a < b ? -1 : 1;
    }
    return origSorter(a, b);
  };
}

export function createFastMappedSorter(
  sorterFn: (a: unknown, b: unknown) => number,
): (field: string) => (a: any, b: any) => number {
  return function slickMappedSorter(field: string) {
    const key = `${field}`;
    if (!key.includes('.')) {
      return function slickMappedCompareSingle(a: any, b: any): number {
        if (!a || !b) return a ? 1 : -1;
        return sorterFn(a[key], b[key]);
      };
    }
    const parts = key.split('.');
    const len = parts.length;
    return function slickMappedComparePath(a: any, b: any): number {
      if (!a || !b) return a ? 1 : -1;
      let av = a;
      let bv = b;
      for (let i = 0; i < len; i++) {
        const part = parts[i];
        av = av[part];
        bv = bv[part];
      }
      return sorterFn(av, bv);
    };
  };
}

function cloneWithOverrides(
  namespace: Record<string, unknown>,
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  const descriptors = Object.getOwnPropertyDescriptors(namespace);
  for (const key in overrides) {
    if (!Object.hasOwn(overrides, key)) continue;
    const prev = descriptors[key];
    const nextVal = overrides[key];
    if (!prev) continue;
    if (prev.get) {
      descriptors[key] = { ...prev, get: () => nextVal };
    } else {
      descriptors[key] = { ...prev, value: nextVal };
    }
  }
  const replacement = Object.create(Object.getPrototypeOf(namespace), descriptors);
  if (!Object.isExtensible(namespace)) Object.preventExtensions(replacement);
  return replacement;
}

function tagFast<T extends (...args: any[]) => any>(fn: T): T {
  (fn as T & { __slickFast?: boolean }).__slickFast = true;
  return fn;
}

const NOOP = tagFast(() => undefined);

const FUZZY_SEP_RE = /[- _'.\u{2019}\u{200b}()/\uFF0F]/gu;

function isFuzzySepCode(c: number): boolean {
  return (
    c === 32 ||
    c === 45 ||
    c === 95 ||
    c === 39 ||
    c === 46 ||
    c === 8217 ||
    c === 8203 ||
    c === 40 ||
    c === 41 ||
    c === 47 ||
    c === 65295
  );
}

type QueryNode = {
  letter: string;
  isSeparator: boolean;
  next: QueryNode | null;
};

type FlatQuery = {
  len: number;
  codes: Uint16Array;
  chars: string[];
  isSep: Uint8Array;
  nextNonSep: Int32Array;
};

const flatQueryCache = new WeakMap<QueryNode, FlatQuery>();
const fuzzyVisited = new Uint8Array(256);
let fuzzyJumps = new Int32Array(32);

let fzCandidate = '';
let fzELen = 0;
let fzQLen = 0;
let fzQCodes: Uint16Array = new Uint16Array(0);
let fzQIsSep: Uint8Array = new Uint8Array(0);
let fzQNextNonSep: Int32Array = new Int32Array(0);
let fzJumpLen = 0;
let fzForwardOrSub = false;
let fzSubstringsOnly = false;

function fuzzySearchWorker(ei: number, qi: number, count: number): number {
  if (ei >= fzELen || qi >= fzQLen || fuzzyVisited[ei] === 1) return -1;
  const ec = fzCandidate.charCodeAt(ei);
  if (ec !== fzQCodes[qi] && !(fzQIsSep[qi] === 1 && isFuzzySepCode(ec))) return -1;
  if (qi === fzQLen - 1) return count;

  fuzzyVisited[ei] = 1;
  let res = fuzzySearchWorker(ei + 1, qi + 1, 0);
  if (res < 0) {
    const nextQi = fzQNextNonSep[qi];
    for (let k = 0; k < fzJumpLen; k++) {
      const ji = fuzzyJumps[k];
      if (fuzzyVisited[ji] === 1 || ji === ei) continue;
      if (fzForwardOrSub && ji < ei) continue;
      if (fzSubstringsOnly && ji > ei + 2) continue;
      res = fuzzySearchWorker(ji, nextQi, 1);
      if (res >= 0) break;
    }
  }
  fuzzyVisited[ei] = 0;
  return res >= 0 ? count + res : -1;
}

function flattenQueryNode(head: QueryNode): FlatQuery {
  let cached = flatQueryCache.get(head);
  if (cached) return cached;
  let len = 0;
  for (let n: QueryNode | null = head; n; n = n.next) len++;
  const codes = new Uint16Array(len);
  const chars: string[] = [];
  const isSep = new Uint8Array(len);
  const nextNonSep = new Int32Array(len);
  let idx = 0;
  for (let n: QueryNode | null = head; n; n = n.next) {
    codes[idx] = n.letter.charCodeAt(0);
    chars.push(n.letter);
    isSep[idx] = n.isSeparator ? 1 : 0;
    idx++;
  }
  for (let i = 0; i < len - 1; i++) {
    let j = i + 1;
    while (j < len - 1 && isSep[j] === 1) j++;
    nextNonSep[i] = j;
  }
  if (len > 0) nextNonSep[len - 1] = len;
  cached = { len, codes, chars, isSep, nextNonSep };
  flatQueryCache.set(head, cached);
  return cached;
}

type FuzzyMatcherInstance = {
  queryNode: QueryNode | null;
  queryNoSeparators: string;
  fuzzyLimit: number;
  canMatchBeyondWordBoundaries: boolean;
  options?: {
    fuzzyCJK?: boolean;
    fuzzyJumpLimit?: number;
    searchForwardOnly?: boolean;
    substringsOnly?: boolean;
  };
  beyondWordBoundaryScore: (noSep: string) => number;
};

/**
 * Slack's `FuzzyMatcher.prototype.score` splits every candidate into an array of
 * single-char strings, recursively constructs a doubly-linked graph with per-char
 * regex matches, and allocates closure + result linked lists on every recursion step.
 * Replacing it with a flat integer-index search over UTF-16 code units produces
 * identical scores with zero per-call object allocations.
 */
export function patchFuzzyMatcherClass(ctor: {
  prototype?: Record<string, unknown>;
  lettersToGraph?: unknown;
  searchWordBoundariesOnly?: unknown;
  containsAllLetters?: unknown;
}): boolean {
  const proto = ctor?.prototype;
  if (
    !proto ||
    typeof proto.score !== 'function' ||
    typeof proto.normalizeAndScore !== 'function' ||
    typeof proto.beyondWordBoundaryScore !== 'function' ||
    typeof ctor.lettersToGraph !== 'function' ||
    typeof ctor.searchWordBoundariesOnly !== 'function' ||
    typeof ctor.containsAllLetters !== 'function'
  ) {
    return false;
  }
  const origScore = proto.score as (this: FuzzyMatcherInstance, candidate: string) => number;
  if ((origScore as { __slickFast?: boolean }).__slickFast) return true;

  proto.score = tagFast(function slickFuzzyScore(this: FuzzyMatcherInstance, candidate: string): number {
    if (!candidate) return Infinity;
    const opts = this.options;
    if (typeof candidate !== 'string' || candidate.length > 256) {
      return origScore.call(this, candidate);
    }
    const qNode = this.queryNode;
    if (!qNode) return Infinity;

    const eLen = candidate.length;
    const minNonSep = this.queryNoSeparators.length;
    if (eLen < minNonSep) return Infinity;

    const q = flattenQueryNode(qNode);
    const qLen = q.len;
    const qCodes = q.codes;
    const qChars = q.chars;
    const qIsSep = q.isSep;
    const qNextNonSep = q.nextNonSep;

    for (let i = 0; i < qLen; i++) {
      if (qIsSep[i] === 0 && candidate.indexOf(qChars[i]) === -1) return Infinity;
    }

    const fuzzyCJK = Boolean(opts?.fuzzyCJK);
    const jumpLimit = opts?.fuzzyJumpLimit || 5;
    if (jumpLimit > fuzzyJumps.length) {
      fuzzyJumps = new Int32Array(jumpLimit);
    }

    let nonSepCount = 0;
    let jumpLen = 0;
    let prevIgn = 1;
    for (let i = 0; i < eLen; i++) {
      const c = candidate.charCodeAt(i);
      // Slack's CJK/Hangul/Kana ranges all start at U+1100; non-CJK strings stay on the zero-alloc path.
      if (fuzzyCJK && c >= 0x1100) return origScore.call(this, candidate);
      if (isFuzzySepCode(c)) {
        prevIgn = 1;
      } else {
        nonSepCount++;
        if (prevIgn === 1 && jumpLen < jumpLimit) {
          fuzzyJumps[jumpLen++] = i;
        }
        prevIgn = 0;
      }
    }

    if (minNonSep > nonSepCount) return Infinity;

    fzCandidate = candidate;
    fzELen = eLen;
    fzQLen = qLen;
    fzQCodes = qCodes;
    fzQIsSep = qIsSep;
    fzQNextNonSep = qNextNonSep;
    fzJumpLen = jumpLen;
    fzSubstringsOnly = Boolean(opts?.substringsOnly);
    fzForwardOrSub = Boolean(opts?.searchForwardOnly) || fzSubstringsOnly;

    let score = fuzzySearchWorker(0, 0, 0);
    if (score < 0) {
      for (let k = 0; k < jumpLen; k++) {
        const ji = fuzzyJumps[k];
        if (ji === 0) continue;
        score = fuzzySearchWorker(ji, 0, 1);
        if (score >= 0) break;
      }
    }
    fzCandidate = '';

    if (score < 0 || score > this.fuzzyLimit) {
      return this.canMatchBeyondWordBoundaries
        ? this.beyondWordBoundaryScore(candidate.replace(FUZZY_SEP_RE, ''))
        : Infinity;
    }
    if (score > 2 && this.canMatchBeyondWordBoundaries) {
      return Math.min(score, this.beyondWordBoundaryScore(candidate.replace(FUZZY_SEP_RE, '')));
    }
    return score;
  });

  return true;
}

export function createMemoizedNormalizer(
  orig: (value?: unknown) => string,
  maxSize = 4096,
): (value?: unknown) => string {
  const cache = new Map<string, string>();
  return tagFast(function slickNormalizeStringForMatching(value?: unknown): string {
    if (typeof value !== 'string') return orig(value);
    const hit = cache.get(value);
    if (hit !== undefined) return hit;
    const out = orig(value);
    if (cache.size >= maxSize) cache.clear();
    cache.set(value, out);
    return out;
  });
}

/**
 * Combined self-disposing structural export patcher for Slack's hottest runtime
 * helpers: LinearModel, bytesToHex, sorter/mappedSorter, telemetry-only Ajv
 * schema validation, countUnreadMessages fast-path, verbose desktop logger
 * quieting, normalizeStringForMatching memoization, and zero-alloc FuzzyMatcher.
 */
export function createRuntimeOptimizationPatcher(onAllDone?: () => void): (exportsObj: unknown) => unknown | undefined {
  let doneLinear = false;
  let doneHex = false;
  let doneSorter = false;
  let doneSchemaGate = false;
  let doneSchema = false;
  let doneLastRead = false;
  let doneUnread = false;
  let doneLogger = false;
  let doneNormalizer = false;
  let doneFuzzy = false;
  let doneAutoTracer = false;

  let shouldValidateSchema: ((id: string) => boolean) | null = null;
  let getLastReadTs: ((state: unknown, channel: unknown) => string | undefined) | null = null;

  const checkAllDone = () => {
    if (
      doneLinear &&
      doneHex &&
      doneSorter &&
      doneSchemaGate &&
      doneSchema &&
      doneLastRead &&
      doneUnread &&
      doneLogger &&
      doneNormalizer &&
      doneFuzzy &&
      doneAutoTracer
    ) {
      onAllDone?.();
    }
  };

  return (exportsObj) => {
    if (!exportsObj || typeof exportsObj !== 'object') return;
    const rec = exportsObj as Record<string, unknown>;

    // 1. bytesToHex (CJS object export with bytesToHex + hexToBytes + bytesToWords)
    if (
      !doneHex &&
      typeof rec.bytesToHex === 'function' &&
      typeof rec.hexToBytes === 'function' &&
      typeof rec.bytesToWords === 'function'
    ) {
      doneHex = true;
      checkAllDone();
      const fastHex = tagFast(fastBytesToHex);
      const desc = Object.getOwnPropertyDescriptor(rec, 'bytesToHex');
      if (desc?.writable) {
        rec.bytesToHex = fastHex;
        return;
      }
      return cloneWithOverrides(rec, { bytesToHex: fastHex });
    }

    // Zero-allocation single pass over own properties to classify candidate modules.
    let keyCount = 0;
    let linearVal: unknown;
    let sorterKey: string | null = null;
    let mappedKey: string | null = null;
    let localeKey: string | null = null;
    let allFunctions = true;
    let gateFn: ((id: string) => boolean) | null = null;
    let hasSchemaFlag = false;
    let validateKey: string | null = null;
    let hasSchemaFound = false;
    let lastReadFn: ((state: unknown, channel: unknown) => string | undefined) | null = null;
    let unreadKey: string | null = null;
    let normalizerKey: string | null = null;
    let fuzzyVal: unknown;
    let logGetLevel = false;
    let logHasWarn = false;
    let logHasError = false;
    let logInfoKey: string | null = null;
    let logDebugKey: string | null = null;
    let logActionKey: string | null = null;
    let logTimeStampKey: string | null = null;
    let logDevHintKey: string | null = null;
    type AutoTracerInstance = {
      enabled?: boolean;
      enable?: unknown;
      isTracingType?: unknown;
      markPhase?: unknown;
      constructor?: { name?: string; prototype?: Record<string, unknown> };
    };

    let autoTracerObj: AutoTracerInstance | null = null;

    for (const k in rec) {
      if (!Object.hasOwn(rec, k)) continue;
      keyCount++;
      let v: unknown;
      try {
        v = rec[k];
      } catch {
        allFunctions = false;
        continue;
      }
      if (typeof v === 'function') {
        const name = v.name;
        if (!doneLinear && name === 'LinearModel') linearVal = v;
        if (!doneFuzzy && name === 'FuzzyMatcher') fuzzyVal = v;
        if (!doneSorter && keyCount <= 3) {
          if (name === 'sorter') sorterKey = k;
          else if (name === 'mappedSorter') mappedKey = k;
          else localeKey = k;
        }
        if (!doneSchemaGate && name === 'shouldValidateSchema') gateFn = v as (id: string) => boolean;
        if (!doneSchema && keyCount <= 2) {
          if (name === 'validateSchema') validateKey = k;
          else if (name === 'hasSchema') hasSchemaFound = true;
        }
        if (!doneLastRead && name === 'getLastReadTs') {
          lastReadFn = v as (state: unknown, channel: unknown) => string | undefined;
        }
        if (!doneUnread && keyCount === 1 && name === 'countUnreadMessages') unreadKey = k;
        if (!doneNormalizer && keyCount === 1 && name === 'normalizeStringForMatching') normalizerKey = k;
        if (!doneLogger && keyCount <= 12) {
          if (name === 'getLogLevel') logGetLevel = true;
          else if (name === 'warn') logHasWarn = true;
          else if (name === 'error') logHasError = true;
          else if (name === 'info') logInfoKey = k;
          else if (name === 'debug') logDebugKey = k;
          else if (name === 'action') logActionKey = k;
          else if (name === 'timeStamp') logTimeStampKey = k;
          else if (name === 'devHint') logDevHintKey = k;
        }
      } else {
        allFunctions = false;
        if (!doneSchemaGate && v === 'tsgo_redux_schema_validate') hasSchemaFlag = true;
        if (
          !doneAutoTracer &&
          v &&
          typeof v === 'object' &&
          (v as { constructor?: { name?: string } }).constructor?.name === 'AutoTracer'
        ) {
          autoTracerObj = v as AutoTracerInstance;
        }
      }
    }
    if (keyCount === 0) return;

    // 2. LinearModel (single-class export with _weightForFeature on prototype)
    if (!doneLinear && linearVal && keyCount <= 3) {
      if (patchLinearModelClass(linearVal as { prototype?: Record<string, unknown> })) {
        doneLinear = true;
        checkAllDone();
        return;
      }
    }

    // 3. sorter + mappedSorter + locale setter (3 exports)
    if (!doneSorter && allFunctions && keyCount === 3 && sorterKey && mappedKey && localeKey) {
      const origSorter = rec[sorterKey] as (a: unknown, b: unknown) => number;
      const origSetLocale = rec[localeKey] as (locale: string) => void;
      if (String(origSorter).includes('Intl.Collator')) {
        let defaultLocale = true;
        const fastSorter = tagFast(createFastSorter(origSorter, () => defaultLocale));
        const fastMapped = tagFast(createFastMappedSorter(fastSorter));
        const wrappedSetLocale = tagFast(function slickSetCollatorLocale(locale: string) {
          defaultLocale = locale === 'en-US';
          return origSetLocale(locale);
        });
        doneSorter = true;
        checkAllDone();
        return cloneWithOverrides(rec, {
          [sorterKey]: fastSorter,
          [mappedKey]: fastMapped,
          [localeKey]: wrappedSetLocale,
        });
      }
    }

    // 4. zhM8: shouldValidateSchema + 'tsgo_redux_schema_validate'
    if (!doneSchemaGate && gateFn && hasSchemaFlag && keyCount <= 4) {
      shouldValidateSchema = gateFn;
      doneSchemaGate = true;
      checkAllDone();
      return;
    }

    // 5. OFEJ: hasSchema + validateSchema
    if (!doneSchema && keyCount === 2 && validateKey && hasSchemaFound) {
      const origValidate = rec[validateKey] as (
        id: string,
        data: unknown,
        opts?: { context?: string; logErrorOnFailure?: boolean; onErrors?: (e: unknown) => void },
      ) => boolean;
      const fastValidate = tagFast(function slickValidateSchema(
        id: string,
        data: unknown,
        opts?: { context?: string; logErrorOnFailure?: boolean; onErrors?: (e: unknown) => void },
      ): boolean {
        // Write-side validation runs 5s after IDB.set solely to fire telemetry beacons.
        if (opts?.context === 'write') return true;
        // Non-enforced read-side schemas unconditionally return true even on failure.
        if (opts?.context === 'read' && shouldValidateSchema && !shouldValidateSchema(id)) return true;
        return origValidate(id, data, opts);
      });
      doneSchema = true;
      checkAllDone();
      return cloneWithOverrides(rec, { [validateKey]: fastValidate });
    }

    // 6. Opi6: getLastReadTs (for countUnreadMessages fast-path)
    if (!doneLastRead && lastReadFn && keyCount > 20) {
      getLastReadTs = lastReadFn;
      doneLastRead = true;
      checkAllDone();
      return;
    }

    // 7. XhxO: countUnreadMessages fast-path when all messages are already read
    if (!doneUnread && keyCount === 1 && unreadKey) {
      const origCount = rec[unreadKey] as (
        state: unknown,
        opts: {
          channel?: { id?: string };
          messages?: Array<{ ts?: string; subtype?: string } | null | undefined>;
          collectUnknownActivityMentions?: boolean;
        },
      ) => Record<string, unknown>;
      const fastCount = tagFast(function slickCountUnreadMessages(
        state: unknown,
        opts: {
          channel?: { id?: string };
          messages?: Array<{ ts?: string; subtype?: string } | null | undefined>;
          collectUnknownActivityMentions?: boolean;
        },
      ) {
        const messages = opts?.messages;
        if (!messages || messages.length === 0) {
          return opts?.collectUnknownActivityMentions
            ? { unreadCnt: 0, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0, unknownActivityMentionTs: [] }
            : { unreadCnt: 0, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0 };
        }
        if (getLastReadTs && opts.channel) {
          const lastRead = getLastReadTs(state, opts.channel);
          if (typeof lastRead === 'string' && lastRead.length > 0) {
            let anyCandidate = false;
            for (let i = 0; i < messages.length; i++) {
              const m = messages[i];
              if (!m) continue;
              if (m.subtype === 'thread_broadcast' || (typeof m.ts === 'string' && m.ts > lastRead)) {
                anyCandidate = true;
                break;
              }
            }
            if (!anyCandidate) {
              return opts.collectUnknownActivityMentions
                ? { unreadCnt: 0, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0, unknownActivityMentionTs: [] }
                : { unreadCnt: 0, unreadHighlightCnt: 0, unreadVIPMentionCnt: 0 };
            }
          }
        }
        return origCount(state, opts);
      });
      doneUnread = true;
      checkAllDone();
      return cloneWithOverrides(rec, { [unreadKey]: fastCount });
    }

    // 8. BEzk: quiet verbose desktop info/debug/action/timeStamp/devHint logging while keeping warn/error intact
    if (!doneLogger && logGetLevel && logHasWarn && logHasError && logInfoKey && logActionKey && keyCount <= 12) {
      doneLogger = true;
      checkAllDone();
      let hasExplicitOverride = false;
      try {
        hasExplicitOverride = Boolean(
          typeof localStorage !== 'undefined' && localStorage.getItem('log_level_override'),
        );
      } catch {}
      if (hasExplicitOverride) return;
      const overrides: Record<string, unknown> = {
        [logInfoKey]: NOOP,
        [logActionKey]: NOOP,
      };
      if (logDebugKey) overrides[logDebugKey] = NOOP;
      if (logTimeStampKey) overrides[logTimeStampKey] = NOOP;
      if (logDevHintKey) overrides[logDevHintKey] = NOOP;
      return cloneWithOverrides(rec, overrides);
    }

    // 9. pRCT: memoize normalizeStringForMatching across repeated Quick Switcher keystrokes
    if (!doneNormalizer && keyCount === 1 && normalizerKey) {
      const origNorm = rec[normalizerKey] as (value?: unknown) => string;
      doneNormalizer = true;
      checkAllDone();
      return cloneWithOverrides(rec, { [normalizerKey]: createMemoizedNormalizer(origNorm) });
    }

    // 10. +EXg: zero-allocation FuzzyMatcher.prototype.score
    if (!doneFuzzy && fuzzyVal && keyCount <= 5) {
      if (
        patchFuzzyMatcherClass(
          fuzzyVal as {
            prototype?: Record<string, unknown>;
            lettersToGraph?: unknown;
            searchWordBoundariesOnly?: unknown;
            containsAllLetters?: unknown;
          },
        )
      ) {
        doneFuzzy = true;
        checkAllDone();
        return;
      }
    }

    // 11. XxFs: keep telemetry AutoTracer disabled so interactions skip span/mark/timer overhead
    if (
      !doneAutoTracer &&
      autoTracerObj &&
      typeof autoTracerObj.enable === 'function' &&
      typeof autoTracerObj.isTracingType === 'function' &&
      typeof autoTracerObj.markPhase === 'function'
    ) {
      autoTracerObj.enabled = false;
      autoTracerObj.enable = NOOP;
      const proto = autoTracerObj.constructor?.prototype;
      if (proto && typeof proto.enable === 'function') proto.enable = NOOP;
      doneAutoTracer = true;
      checkAllDone();
      return;
    }
  };
}

const RUNTIME_PATCH_EXPORT_NAMES = [
  'bytesToHex',
  'LinearModel',
  'sorter',
  'shouldValidateSchema',
  'validateSchema',
  'getLastReadTs',
  'countUnreadMessages',
  'getLogLevel',
  'normalizeStringForMatching',
  'FuzzyMatcher',
  'AutoTracer',
] as const;

let installed = false;

export function installRuntimePatches(): void {
  if (installed) return;
  installed = true;
  let stop: (() => void) | undefined;
  stop = patchModuleByExportName(
    RUNTIME_PATCH_EXPORT_NAMES,
    createRuntimeOptimizationPatcher(() => stop?.()),
  );
}
