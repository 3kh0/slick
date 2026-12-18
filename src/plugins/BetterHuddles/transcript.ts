// A huddle's transcript: what people said (final caption results) and what
// happened (joins, screen shares, captions starting…), kept per huddle in
// plugin storage. Grouped for the Captions page like Slack groups messages.

import type { CaptionLine, CaptionLineWord, TranscriptResult } from './captions.ts';

export type CallEventType =
  | 'joined'
  | 'left'
  | 'screen-share-started'
  | 'screen-share-stopped'
  | 'hand-raised'
  | 'hand-lowered'
  | 'captions-started'
  | 'captions-stopped'
  | 'language-changed'
  | 'topic-changed'
  | 'reconnecting'
  | 'reconnected';

const EVENT_TYPES = new Set<string>([
  'joined',
  'left',
  'screen-share-started',
  'screen-share-stopped',
  'hand-raised',
  'hand-lowered',
  'captions-started',
  'captions-stopped',
  'language-changed',
  'topic-changed',
  'reconnecting',
  'reconnected',
]);

export interface SpeechEntry {
  kind: 'speech';
  /** `<Chime result id>:<run>`: one result can hold several speakers. */
  id: string;
  userId: string;
  text: string;
  /** When the first word was said (Chime's clock, epoch ms). */
  at: number;
  endAt: number;
}

export interface EventEntry {
  kind: 'event';
  id: string;
  type: CallEventType;
  at: number;
  /** Who it's about; '' for the huddle itself (captions, topic). */
  userId: string;
  /** A language code, a topic, or why captions stopped. */
  detail: string;
}

export type TranscriptEntry = SpeechEntry | EventEntry;

/** A final caption result as one entry per run of words from the same speaker. */
export function speechEntries(result: TranscriptResult): SpeechEntry[] {
  const entries: SpeechEntry[] = [];
  for (const word of result.words) {
    const last = entries.at(-1);
    if (last && last.userId === word.userId) {
      last.text += ` ${word.text}`;
      last.endAt = Math.max(last.endAt, word.endMs);
      continue;
    }
    entries.push({
      kind: 'speech',
      id: `${result.resultId}:${entries.length}`,
      userId: word.userId,
      text: word.text,
      at: word.startMs,
      endAt: word.endMs,
    });
  }
  return entries;
}

// Storage: `transcript:<room>` says what the huddle was, and each visit to it
// writes its entries to its own `transcript:<room>:<visit>-<n>` chunks, small
// enough for one storage value (the web extension caps one at 256 KiB), so an
// append rewrites only the newest chunk and never touches an earlier visit's.

export const TRANSCRIPT_FORMAT = 1;
export const CHUNK_MAX_CHARS = 64_000;

export interface TranscriptMeta {
  v: typeof TRANSCRIPT_FORMAT;
  roomId: string;
  channelId: string;
  startedAt: number;
  updatedAt: number;
}

type StoredSpeech = ['s', string, string, string, number, number];
type StoredEvent = ['e', string, string, number, string, string];
export type StoredEntry = StoredSpeech | StoredEvent;

export interface StoredChunk {
  v: typeof TRANSCRIPT_FORMAT;
  entries: StoredEntry[];
}

const safeRoom = (roomId: string) => roomId.replace(/[^A-Za-z0-9_-]/g, '_');
export const transcriptMetaKey = (roomId: string) => `transcript:${safeRoom(roomId)}`;
export const transcriptChunkPrefix = (roomId: string) => `${transcriptMetaKey(roomId)}:`;
export const transcriptChunkKey = (roomId: string, visit: string, index: number) =>
  `${transcriptChunkPrefix(roomId)}${visit}-${String(index).padStart(4, '0')}`;

export function encodeEntry(entry: TranscriptEntry): StoredEntry {
  return entry.kind === 'speech'
    ? ['s', entry.id, entry.userId, entry.text, entry.at, entry.endAt]
    : ['e', entry.id, entry.type, entry.at, entry.userId, entry.detail];
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function decodeEntry(raw: unknown): TranscriptEntry | null {
  if (!Array.isArray(raw)) return null;
  if (raw[0] === 's') {
    const [, id, userId, text, at, endAt] = raw;
    if (!isText(id) || !isText(userId) || !isText(text) || !isTime(at) || !isTime(endAt)) return null;
    return { kind: 'speech', id, userId, text, at, endAt };
  }
  if (raw[0] === 'e') {
    const [, id, type, at, userId, detail] = raw;
    if (!isText(id) || !isText(type) || !EVENT_TYPES.has(type) || !isTime(at) || !isText(userId) || !isText(detail))
      return null;
    return { kind: 'event', id, type: type as CallEventType, at, userId, detail };
  }
  return null;
}

/** A stored chunk's entries; anything unreadable is skipped rather than losing the rest. */
export function decodeChunk(raw: unknown): TranscriptEntry[] {
  const entries = (raw as Partial<StoredChunk> | null)?.entries;
  if (!Array.isArray(entries)) return [];
  return entries.map(decodeEntry).filter((entry): entry is TranscriptEntry => entry !== null);
}

/** Roughly how much of a chunk an entry takes up once stored. */
export const storedSize = (entry: TranscriptEntry) => JSON.stringify(encodeEntry(entry)).length + 1;

export function parseMeta(raw: unknown): TranscriptMeta | null {
  const meta = raw as Partial<TranscriptMeta> | null;
  if (!meta || meta.v !== TRANSCRIPT_FORMAT || !isText(meta.roomId) || !isTime(meta.startedAt)) return null;
  return {
    v: TRANSCRIPT_FORMAT,
    roomId: meta.roomId,
    channelId: isText(meta.channelId) ? meta.channelId : '',
    startedAt: meta.startedAt,
    updatedAt: isTime(meta.updatedAt) ? meta.updatedAt : meta.startedAt,
  };
}

/** Oldest first; entries at the same moment keep the order they were recorded in. */
export function byTime(entries: readonly TranscriptEntry[]): TranscriptEntry[] {
  return entries.toSorted((first, second) => first.at - second.at);
}

// Wording

const languageNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' });
  } catch {
    return null;
  }
})();

/** "English (United States)" for `en-US`, or the code itself. */
export function languageName(code: string): string {
  try {
    return languageNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** An event as "<actor> <text>", or just text when it isn't about anyone. */
export function eventParts(entry: EventEntry): { actor: string | null; text: string } {
  const actor = entry.userId || null;
  switch (entry.type) {
    case 'joined':
      return { actor, text: 'joined the huddle' };
    case 'left':
      return { actor, text: 'left the huddle' };
    case 'screen-share-started':
      return { actor, text: 'started sharing their screen' };
    case 'screen-share-stopped':
      return { actor, text: 'stopped sharing their screen' };
    case 'hand-raised':
      return { actor, text: 'raised their hand' };
    case 'hand-lowered':
      return { actor, text: 'lowered their hand' };
    case 'captions-started':
      return {
        actor: null,
        text: entry.detail ? `Captions started in ${languageName(entry.detail)}` : 'Captions started',
      };
    case 'captions-stopped':
      return { actor: null, text: entry.detail ? `Captions stopped: ${entry.detail}` : 'Captions stopped' };
    case 'language-changed':
      return { actor: null, text: `Caption language changed to ${languageName(entry.detail)}` };
    case 'topic-changed':
      return actor
        ? { actor, text: `changed the topic to “${entry.detail}”` }
        : { actor: null, text: `Topic changed to “${entry.detail}”` };
    case 'reconnecting':
      return { actor: null, text: 'Your connection dropped; reconnecting' };
    case 'reconnected':
      return { actor: null, text: 'You reconnected' };
  }
}

export function eventSentence(entry: EventEntry, nameOf: (userId: string) => string): string {
  const { actor, text } = eventParts(entry);
  return actor ? `${nameOf(actor)} ${text}` : text;
}

// The Captions page

export interface TranscriptLine {
  key: string;
  at: number;
  words: CaptionLineWord[];
  /** Still being said (Chime may change it). */
  partial: boolean;
  /** While searching: shown because it matches (true) or as context around a match (false). */
  match: boolean | null;
}

export type TranscriptRow =
  | { kind: 'day'; key: string; at: number }
  | { kind: 'gap'; key: string }
  | { kind: 'speaker'; key: string; userId: string; at: number; lines: TranscriptLine[] }
  | { kind: 'event'; key: string; entry: EventEntry; match: boolean | null };

/** Lines from the same speaker within this long of each other share one header, like Slack messages. */
export const GROUP_GAP_MS = 5 * 60_000;

type Item =
  | { kind: 'speech'; key: string; userId: string; at: number; words: CaptionLineWord[]; partial: boolean }
  | { kind: 'event'; key: string; at: number; entry: EventEntry };

const itemText = (item: Item) =>
  item.kind === 'speech' ? item.words.map((word) => word.text).join(' ') : eventParts(item.entry).text;

const localDay = (ms: number) => new Date(ms).toDateString();

export interface TranscriptView {
  rows: TranscriptRow[];
  /** Lines and events matching the search; 0 without one. */
  matches: number;
}

/**
 * The page's rows: recorded entries plus lines still being said, oldest first,
 * grouped by speaker. With a query, only matches, each with the line said before
 * and after it as context.
 */
export function transcriptView(
  entries: readonly TranscriptEntry[],
  live: readonly CaptionLine[],
  { query = '', dayOf = localDay }: { query?: string; dayOf?: (ms: number) => string } = {},
): TranscriptView {
  const items: Item[] = [
    ...entries.map((entry): Item =>
      entry.kind === 'speech'
        ? {
            kind: 'speech',
            key: entry.id,
            userId: entry.userId,
            at: entry.at,
            words: [{ text: entry.text, partial: false }],
            partial: false,
          }
        : { kind: 'event', key: entry.id, at: entry.at, entry },
    ),
    ...live.map((line): Item => ({
      kind: 'speech',
      key: `live-${line.key}`,
      userId: line.userId,
      at: line.startMs,
      words: line.words,
      partial: line.words.some((word) => word.partial),
    })),
  ].toSorted((first, second) => first.at - second.at);

  const needle = query.trim().toLowerCase();
  const matched = needle ? items.map((item) => itemText(item).toLowerCase().includes(needle)) : null;
  const shown = matched ? [...matched] : null;
  if (matched && shown) {
    // Context is the nearest line said either side, past any events in between.
    const spoken = items.flatMap((item, index) => (item.kind === 'speech' ? [index] : []));
    spoken.forEach((index, at) => {
      if (!matched[index]) return;
      if (at > 0) shown[spoken[at - 1]] = true;
      if (at < spoken.length - 1) shown[spoken[at + 1]] = true;
    });
  }
  // How many lines are hidden before each item, to tell where something was left out.
  const hiddenBefore = [0];
  items.forEach((item, index) =>
    hiddenBefore.push(hiddenBefore[index] + (shown && !shown[index] && item.kind === 'speech' ? 1 : 0)),
  );

  const rows: TranscriptRow[] = [];
  let previous: { index: number; item: Item } | null = null;
  items.forEach((item, index) => {
    if (shown && !shown[index]) return;
    const match = matched ? matched[index] : null;
    const skipped = !!previous && hiddenBefore[index] > hiddenBefore[previous.index + 1];
    if (previous && dayOf(previous.item.at) !== dayOf(item.at))
      rows.push({ kind: 'day', key: `day-${item.key}`, at: item.at });
    else if (skipped) rows.push({ kind: 'gap', key: `gap-${item.key}` });
    const row = rows.at(-1);
    const contiguous = !!previous && !skipped;
    if (item.kind === 'event') rows.push({ kind: 'event', key: item.key, entry: item.entry, match });
    else {
      const line: TranscriptLine = { key: item.key, at: item.at, words: item.words, partial: item.partial, match };
      const lastAt = row?.kind === 'speaker' ? row.lines.at(-1)!.at : 0;
      if (row?.kind === 'speaker' && contiguous && row.userId === item.userId && item.at - lastAt < GROUP_GAP_MS)
        row.lines.push(line);
      else rows.push({ kind: 'speaker', key: item.key, userId: item.userId, at: item.at, lines: [line] });
    }
    previous = { index, item };
  });
  return { rows, matches: matched ? matched.filter(Boolean).length : 0 };
}

/** `text` split around case-insensitive occurrences of `query`, for highlighting. */
export function highlightParts(text: string, query: string): { text: string; match: boolean }[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [{ text, match: false }];
  const parts: { text: string; match: boolean }[] = [];
  const haystack = text.toLowerCase();
  let from = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}

// Export

export interface TranscriptTextOptions {
  /** "Huddle in #general". */
  title: string;
  nameOf: (userId: string) => string;
  /** A time of day, like 10:02:13. */
  time: (ms: number) => string;
  /** A calendar day, like Friday, 18 December 2026; also tells days apart. */
  date: (ms: number) => string;
  exportedAt: number;
}

/** The whole transcript as plain text: a header, then one line per caption or event under each day. */
export function transcriptText(entries: readonly TranscriptEntry[], options: TranscriptTextOptions): string {
  const { title, nameOf, time, date, exportedAt } = options;
  const lines = [title, `Exported ${date(exportedAt)} at ${time(exportedAt)}`];
  let day = '';
  for (const entry of byTime(entries)) {
    const entryDay = date(entry.at);
    if (entryDay !== day) {
      day = entryDay;
      lines.push('', entryDay);
    }
    const said = entry.kind === 'speech' ? `${nameOf(entry.userId)}: ${entry.text}` : eventSentence(entry, nameOf);
    lines.push(`[${time(entry.at)}] ${said}`);
  }
  if (!entries.length) lines.push('', 'Nothing was captioned in this huddle.');
  return `${lines.join('\n')}\n`;
}

/** A file name for the export, from the conversation and when the huddle started. */
export function transcriptFileName(conversation: string, startedAt: number): string {
  const start = new Date(startedAt);
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())} ${pad(start.getHours())}.${pad(start.getMinutes())}`;
  const place = conversation
    .replace(/[\\/:*?"<>|#]/g, '')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 60);
  return `Huddle transcript${place ? ` - ${place}` : ''} - ${stamp}.txt`;
}
