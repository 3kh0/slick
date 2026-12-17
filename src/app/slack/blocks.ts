// Block Kit conversion via Slack's own converters, so mention, link and emoji
// resolution match what Slack's composer sends. They need the store's state.

import type { Delta } from '../../shared/delta.ts';
import { getStore } from './redux.ts';
import { getExport, waitForExport } from './webpack.ts';

/** One Block Kit block. Slack's composer produces `rich_text` blocks. */
export type Block = Record<string, unknown>;

/** Options Slack's converter accepts; all default off inside Slack itself. */
export type FromDeltaOptions = {
  convertEmpty?: boolean;
  trimEndingWhitespace?: boolean;
  trimStartingWhitespace?: boolean;
  expandTruncatedLinks?: boolean;
  useExpandedRichText?: boolean;
  splitSectionsOnNewlines?: boolean;
  supportNonRichTextBlocks?: boolean;
  useRichTextHeadersAndDividers?: boolean;
};

type ConvertDeltaToBlocks = (arg: {
  delta: Delta;
  options?: FromDeltaOptions;
  state: unknown;
}) => { blocks?: Block[] } | undefined;
type ConvertBlocksToText = (state: unknown, blocks: Block[]) => string;
type DeltaConstructor = new (ops?: unknown[]) => Delta;

type Converters = {
  convertDeltaToBlocks: ConvertDeltaToBlocks;
  convertBlocksToPlainText: ConvertBlocksToText;
  convertBlocksToMarkdown: ConvertBlocksToText;
  Delta: DeltaConstructor;
};
type Wanted = keyof Converters;
const NAMED = ['convertDeltaToBlocks', 'convertBlocksToPlainText', 'convertBlocksToMarkdown'];

const named = (name: string) => (exp: any) => typeof exp === 'function' && (exp.displayName || exp.name) === name;

/** Quill's Delta class, identified by its prototype rather than by name. */
const isDelta = (exp: any): boolean => {
  if (typeof exp !== 'function' || !exp.prototype) return false;
  const proto = exp.prototype;
  return (
    typeof proto.insert === 'function' &&
    typeof proto.retain === 'function' &&
    typeof proto.concat === 'function' &&
    typeof proto.compose === 'function'
  );
};

function state(): unknown {
  const store = getStore();
  if (!store) throw new Error('[slick] Block Kit: redux store unavailable');
  return store.getState();
}

const found: Partial<Converters> = {};
const waiting = new Map<Wanted, Promise<any>>();
let scanned = false;

// Nothing is looked up until a consumer first converts, and then in one scan for all four.
function lookup<K extends Wanted>(key: K): Converters[K] | undefined {
  if (!scanned) {
    scanned = true;
    let missing = NAMED.length + 1;
    getExport((exp: any) => {
      if (typeof exp !== 'function') return false;
      const name = exp.displayName || exp.name;
      const wanted = (NAMED.includes(name) ? name : isDelta(exp) ? 'Delta' : undefined) as Wanted | undefined;
      if (wanted && !found[wanted]) {
        found[wanted] = exp;
        missing--;
      }
      return !missing;
    });
    // Modules that load later still fill `found`, so a synchronous caller finds them.
    for (const wanted of [...NAMED, 'Delta'] as Wanted[]) if (!found[wanted]) void load(wanted);
  }
  return found[key];
}

function load<K extends Wanted>(key: K): Promise<Converters[K]> {
  const value = lookup(key);
  if (value) return Promise.resolve(value);
  let promise = waiting.get(key);
  if (!promise) {
    promise = waitForExport(key === 'Delta' ? isDelta : named(key)).then((exp) => (found[key] ??= exp as any));
    waiting.set(key, promise);
  }
  return promise;
}

/** `fromDelta` without waiting, for code that has to answer before Slack moves on. */
export function fromDeltaNow(content: Delta | unknown[]): Block[] {
  const convert = lookup('convertDeltaToBlocks');
  const DeltaClass = Array.isArray(content) ? lookup('Delta') : undefined;
  if (!convert || (Array.isArray(content) && !DeltaClass)) {
    void load('convertDeltaToBlocks');
    void load('Delta');
    throw new Error('[slick] Block Kit: convertDeltaToBlocks has not loaded');
  }
  const delta = DeltaClass ? new DeltaClass(content as unknown[]) : (content as Delta);
  return convert({ delta, state: state() })?.blocks ?? [];
}

/** Build a real Delta from raw ops, e.g. the `ops` array on a stored draft. */
async function makeDelta(ops: unknown[]): Promise<Delta> {
  const DeltaClass = await load('Delta');
  return new DeltaClass(ops);
}

/** Convert composer content (a Delta or a draft's raw ops) to Block Kit. */
async function fromDelta(content: Delta | unknown[], options?: FromDeltaOptions): Promise<Block[]> {
  const convert = await load('convertDeltaToBlocks');
  const delta = Array.isArray(content) ? await makeDelta(content) : content;
  return convert({ delta, options, state: state() })?.blocks ?? [];
}

/** Flatten blocks to plain text, for a notification or search fallback. */
async function toPlainText(blocks: Block[]): Promise<string> {
  return (await load('convertBlocksToPlainText'))(state(), blocks);
}

/** Render blocks as Markdown, with mentions and links resolved to names. */
async function toMarkdown(blocks: Block[]): Promise<string> {
  return (await load('convertBlocksToMarkdown'))(state(), blocks);
}

export const blocksReady = Promise.resolve({ makeDelta, fromDelta, toPlainText, toMarkdown });

export type BlocksAPI = Awaited<typeof blocksReady>;
