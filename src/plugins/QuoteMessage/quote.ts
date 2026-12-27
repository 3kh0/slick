import type { DeltaOp } from '../../shared/delta.ts';

export type Target = { channelId: string; ts: string; threadTs?: string; container?: string };

// Quill formats a whole line on its trailing newline. Slack quotes lists and code with `border`.
const quoted = (format: DeltaOp['attributes']) =>
  format?.list || format?.['code-block'] ? { ...format, border: 1 } : { blockquote: true };

export function quoteOps(ops: readonly DeltaOp[]): DeltaOp[] {
  const lines: { content: DeltaOp[]; format?: DeltaOp['attributes'] }[] = [{ content: [] }];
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
      } else if (part) lines.at(-1)!.content.push({ ...op, insert: part });
    }
  }
  const blank = ({ content, format }: (typeof lines)[number]) =>
    !content.length && !format?.list && !format?.['code-block'];
  while (lines.length && blank(lines.at(-1)!)) lines.pop();
  return lines.flatMap(({ content, format }) => [...content, { insert: '\n', attributes: quoted(format) }]);
}

const length = (ops: readonly DeltaOp[]) =>
  ops.reduce((sum, op) => sum + ('insert' in op && typeof op.insert === 'string' ? op.insert.length : 1), 0);

/** Appends a quote to a draft (which always ends in a newline) and leaves the cursor on a plain line below it. */
export function appendQuote(draft: readonly DeltaOp[], quote: DeltaOp[]): { ops: DeltaOp[]; cursor: number } {
  const size = length(draft);
  if (size <= 1) return { ops: quote, cursor: length(quote) };

  // The format of the draft's last two lines, and whether the very last one is empty.
  const newlines = draft.flatMap((op) =>
    'insert' in op && typeof op.insert === 'string'
      ? Array.from(op.insert.matchAll(/\n/g), () => op.attributes ?? {})
      : [],
  );
  const text = draft.map((op) => ('insert' in op && typeof op.insert === 'string' ? op.insert : ' ')).join('');
  const quotedLine = (format?: DeltaOp['attributes']) => !!(format?.blockquote || format?.border);
  const emptyLast = text.endsWith('\n\n') && !Object.keys(newlines.at(-1)!).length && !quotedLine(newlines.at(-2));

  if (emptyLast) return { ops: [{ retain: size - 1 }, ...quote], cursor: size - 1 + length(quote) };
  // Keep two quotes from merging into one block.
  const gap: DeltaOp[] = quotedLine(newlines.at(-1)) ? [{ insert: '\n' }] : [];
  return {
    ops: [{ retain: size }, ...gap, ...quote, { insert: '\n' }],
    cursor: size + length(gap) + length(quote),
  };
}

/** Where the button goes among the toolbar's child keys: after Reply in thread, which thread replies don't have. */
export function buttonSlot(keys: string[]): number {
  for (const name of ['comment_button', 'add_reaction_button']) {
    const at = keys.findIndex((key) => key.endsWith(name));
    if (at >= 0) return at + 1;
  }
  // Otherwise just before the overflow menu, which Slack renders last.
  return Math.max(0, keys.length - 1);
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
  return threadTs && threadTs !== ts ? (thread ?? main) : (main ?? thread);
}
