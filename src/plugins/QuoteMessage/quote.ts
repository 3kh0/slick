import type { DeltaOp } from '../../shared/delta.ts';

export type Target = { channelId: string; ts: string; threadTs?: string; container?: string };

/** `rich` is Slack's normal composer; the other two send what is typed, so the quote has to be written out. */
export type Syntax = 'rich' | 'markdown' | 'mrkdwn';
type Line = { content: DeltaOp[]; format?: DeltaOp['attributes'] };

// Quill formats a whole line on its trailing newline.
function toLines(ops: readonly DeltaOp[]): Line[] {
  const lines: Line[] = [{ content: [] }];
  for (const op of ops) {
    if (!('insert' in op)) continue;
    if (typeof op.insert !== 'string') {
      lines.at(-1)!.content.push(op);
      continue;
    }
    for (const part of op.insert.split(/(\n)/)) {
      if (part === '\n') {
        lines.at(-1)!.format = op.attributes;
        lines.push({ content: [] });
      } else if (part) lines.at(-1)!.content.push(unlinked({ ...op, insert: part }));
    }
  }
  const blank = ({ content, format }: Line) => !content.length && !format?.list && !format?.['code-block'];
  while (lines.length && blank(lines.at(-1)!)) lines.pop();
  return lines.map(({ content, format }) => ({ content: silenced(content), format }));
}

// Quoting must not ping a channel or user group again. The zero-width space stops Slack re-linking the text.
// No word boundary: formatting markers can add one after `@channel` once written out.
const BROADCAST = /@(?=channel|here|everyone)|<(?=!)/gi;

// Only a known person or channel stays linked; broadcasts, groups and unresolved mentions don't.
function unlinked(op: DeltaOp & { insert: string }): DeltaOp {
  const { slackmention, ...attributes } = op.attributes ?? {};
  const id: string = slackmention?.id ?? '';
  if (!slackmention || (id !== 'UNVERIFIED' && /^[UWCGD][A-Z0-9]+$/.test(id))) return op;
  return { insert: op.insert.replace('@', '@\u200b'), attributes };
}

// Matched on the whole line, since formatting can split `@channel` across ops.
function silenced(content: DeltaOp[]): DeltaOp[] {
  const plain = (op: DeltaOp) =>
    'insert' in op && typeof op.insert === 'string' && !op.attributes?.slackmention ? op.insert : undefined;
  const line = content.map((op) => plain(op) ?? '\0').join('');
  const breaks = Array.from(line.matchAll(BROADCAST), (match) => match.index + 1);
  let start = 0;
  return content.map((op) => {
    const text = plain(op);
    const from = start;
    start += text?.length ?? 1;
    if (text === undefined) return op;
    const cuts = [0, ...breaks.filter((at) => at > from && at <= start).map((at) => at - from), text.length];
    const insert = cuts.slice(1).map((end, i) => text.slice(cuts[i], end));
    return { ...op, insert: insert.join('\u200b') };
  });
}

// Slack quotes lists and code with `border`.
const quoted = (format: DeltaOp['attributes']) =>
  format?.list || format?.['code-block'] ? { ...format, border: 1 } : { blockquote: true };

// A quote can't hold a heading, so keep its emphasis.
const emphasised = ({ content, format }: Line) =>
  format?.header ? content.map((op) => ({ ...op, attributes: { ...op.attributes, bold: true } })) : content;

export const quoteOps = (ops: readonly DeltaOp[]): DeltaOp[] =>
  toLines(ops).flatMap((line) => [...emphasised(line), { insert: '\n', attributes: quoted(line.format) }]);

const MARKS = {
  markdown: { bold: '**', italic: '_', strike: '~~', code: '`' },
  mrkdwn: { bold: '*', italic: '_', strike: '~', code: '`' },
};

function written(op: DeltaOp, syntax: keyof typeof MARKS): DeltaOp[] {
  if (!('insert' in op) || typeof op.insert !== 'string' || op.attributes?.slackmention) return [op];
  // Markers must hug the text, not the spaces around it.
  const [, before, text, after] = op.insert.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  if (!text) return [op];
  let result =
    syntax === 'markdown' && !op.attributes?.code
      ? text
          .replace(/[\\`*_~[\]<>#|]/g, '\\$&')
          .replace(/^(\d+)([.)])(?=\s)/, '$1\\$2')
          .replace(/^([-+])(?=\s)/, '\\$1')
      : text;
  for (const [name, mark] of Object.entries(MARKS[syntax]).toReversed())
    if (op.attributes?.[name]) result = `${mark}${result}${mark}`;
  // A written-out link is text again, so its URL must not spell a broadcast either.
  const link: unknown = op.attributes?.link?.replace(BROADCAST, (char: string) => encodeURIComponent(char));
  if (typeof link === 'string' && link !== text)
    result = syntax === 'markdown' ? `[${result}](${link})` : `${result} (${link})`;
  else if (typeof link === 'string') result = link;
  return [{ insert: before + result + after }];
}

/** The quote as typed `>` lines, for composers that drop formatting attributes on send. */
export function writtenQuoteOps(ops: readonly DeltaOp[], syntax: keyof typeof MARKS): DeltaOp[] {
  const lines = toLines(ops);
  return lines.flatMap(({ content, format }, i) => {
    const code = !!format?.['code-block'];
    const fence = { insert: '> ```\n' };
    const list = format?.list ? `${'  '.repeat(format.indent ?? 0)}${format.list === 'ordered' ? '1.' : '-'} ` : '';
    return [
      ...(code && !lines[i - 1]?.format?.['code-block'] ? [fence] : []),
      { insert: `> ${list}` },
      ...(code ? content : emphasised({ content, format }).flatMap((op) => written(op, syntax))),
      { insert: '\n' },
      ...(code && !lines[i + 1]?.format?.['code-block'] ? [fence] : []),
    ];
  });
}

const length = (ops: readonly DeltaOp[]) =>
  ops.reduce((sum, op) => sum + ('insert' in op && typeof op.insert === 'string' ? op.insert.length : 1), 0);

/** Appends a quote to a draft (which always ends in a newline) and leaves the cursor on a plain line below it. */
export function appendQuote(
  draft: readonly DeltaOp[],
  quote: DeltaOp[],
  syntax: Syntax = 'rich',
): { ops: DeltaOp[]; cursor: number } {
  // Markdown pulls the next line into the quote unless a blank one comes first.
  const spacer: DeltaOp[] = syntax === 'markdown' ? [{ insert: '\n' }] : [];
  const block = [...quote, ...spacer];
  const size = length(draft);
  if (size <= 1) {
    const keys = Object.keys(draft[0]?.attributes ?? {});
    if (keys.length) block.push({ retain: 1, attributes: Object.fromEntries(keys.map((key) => [key, null])) });
    return { ops: block, cursor: length(quote) + spacer.length };
  }

  // The format of the draft's last two lines, and whether the very last one is empty.
  const newlines = draft.flatMap((op) =>
    'insert' in op && typeof op.insert === 'string'
      ? Array.from(op.insert.matchAll(/\n/g), () => op.attributes ?? {})
      : [],
  );
  const text = draft.map((op) => ('insert' in op && typeof op.insert === 'string' ? op.insert : ' ')).join('');
  const quotedLine = (format?: DeltaOp['attributes']) => !!(format?.blockquote || format?.border);
  const emptyLast = text.endsWith('\n\n') && !Object.keys(newlines.at(-1)!).length && !quotedLine(newlines.at(-2));

  if (emptyLast) return { ops: [{ retain: size - 1 }, ...block], cursor: size - 1 + length(block) };
  // Keep two quotes from merging into one block.
  const gap: DeltaOp[] = quotedLine(newlines.at(-1)) ? [{ insert: '\n' }] : [];
  return {
    ops: [{ retain: size }, ...gap, ...block, { insert: '\n' }],
    cursor: size + length(gap) + length(block),
  };
}

/** “@author in #channel”, or what of it is known. */
export function linkLabel(author?: string, channel?: string) {
  if (author) return channel ? `@${author} in #${channel}` : `@${author}`;
  return channel ? `message in #${channel}` : undefined;
}

/** Adds a link at the end of a draft, spaced from what is already typed. */
export function appendLink(draft: readonly DeltaOp[], url: string, syntax: Syntax = 'rich', label?: string) {
  // Plain-text composers can't carry a label, so they get the bare link.
  const shown = syntax === 'rich' && label ? label : url;
  const link: DeltaOp = syntax === 'rich' ? { insert: shown, attributes: { link: url } } : { insert: url };
  const end = Math.max(length(draft) - 1, 0);
  const text = draft.map((op) => ('insert' in op && typeof op.insert === 'string' ? op.insert : ' ')).join('');
  const space: DeltaOp[] = /\S$/.test(text.slice(0, -1)) ? [{ insert: ' ' }] : [];
  const ops = [...(end ? [{ retain: end }] : []), ...space, link, { insert: ' ' }];
  return { ops, cursor: end + space.length + shown.length + 1 };
}

export const inThread = (container?: string) => container === 'Thread' || container === 'Threads';

/** The composer replying where the message was clicked. Menus don't always say where that was. */
export function pickComposer<T extends { channelId: string; threadTs?: string }>(
  composers: T[],
  { channelId, ts, threadTs, container }: Target,
): T | undefined {
  const here = composers.filter((composer) => composer.channelId === channelId);
  const main = here.find((composer) => !composer.threadTs);
  const thread = here.find((composer) => composer.threadTs === (threadTs ?? ts));
  if (inThread(container)) return thread;
  if (container === 'Channel') return main;
  // A reply with no thread composer open (e.g. from Search) must not land in the channel.
  return threadTs && threadTs !== ts ? thread : (main ?? thread);
}
