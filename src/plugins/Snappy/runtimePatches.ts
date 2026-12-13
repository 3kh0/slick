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

/**
 * Combined self-disposing structural export patcher for Slack's hottest runtime
 * helpers: LinearModel, bytesToHex, sorter/mappedSorter, telemetry-only Ajv
 * schema validation, and countUnreadMessages fast-path.
 */
export function createRuntimeOptimizationPatcher(onAllDone?: () => void): (exportsObj: unknown) => unknown | undefined {
  let doneLinear = false;
  let doneHex = false;
  let doneSorter = false;
  let doneSchemaGate = false;
  let doneSchema = false;
  let doneLastRead = false;
  let doneUnread = false;

  let shouldValidateSchema: ((id: string) => boolean) | null = null;
  let getLastReadTs: ((state: unknown, channel: unknown) => string | undefined) | null = null;

  const checkAllDone = () => {
    if (doneLinear && doneHex && doneSorter && doneSchemaGate && doneSchema && doneLastRead && doneUnread) {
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
      } else {
        allFunctions = false;
        if (!doneSchemaGate && v === 'tsgo_redux_schema_validate') hasSchemaFlag = true;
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
