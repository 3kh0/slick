// Live captions. Slack's rooms.startTranscription turns on Chime's meeting
// transcription, which sends every attendee the same stream of results; a
// result is re-sent (with the same id) as Chime refines it.

/** One spoken word, with any punctuation that follows it. */
export interface CaptionWord {
  userId: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface TranscriptResult {
  resultId: string;
  words: CaptionWord[];
}

/** A word as kept in the call: which result it came from and when that result last arrived. */
export interface HeldCaptionWord extends CaptionWord {
  resultId: string;
  receivedAt: number;
}

export interface CaptionLine {
  key: string;
  userId: string;
  text: string;
  /** When the newest word in the line arrived (Date.now()). */
  updatedAt: number;
}

type RawItem = {
  type?: unknown;
  content?: unknown;
  startTimeMs?: unknown;
  endTimeMs?: unknown;
  attendee?: { attendeeId?: unknown; externalUserId?: unknown };
};

/**
 * The words in a Chime transcript event, or null for status events (started,
 * stopped, failed...). Punctuation joins the word before it, like Slack's
 * `processAwsTranscription`; words whose speaker can't be mapped are dropped.
 */
export function transcriptResultFrom(
  event: unknown,
  userIdOf: (attendee: { attendeeId: string; externalUserId: string }) => string | null,
  now = Date.now(),
): TranscriptResult | null {
  if (!event || typeof event !== 'object' || 'type' in event) return null;
  const result = (event as { results?: unknown }).results;
  const first = Array.isArray(result) ? (result[0] as Record<string, unknown> | undefined) : undefined;
  if (!first || typeof first.resultId !== 'string' || !first.resultId) return null;
  const alternatives = Array.isArray(first.alternatives) ? first.alternatives : [];
  const items = ((alternatives[0] as { items?: unknown } | undefined)?.items ?? []) as RawItem[];
  const words: CaptionWord[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (typeof item.content !== 'string') continue;
    const userId = userIdOf({
      attendeeId: String(item.attendee?.attendeeId ?? ''),
      externalUserId: String(item.attendee?.externalUserId ?? ''),
    });
    if (!userId) continue;
    const endMs = typeof item.endTimeMs === 'number' && item.endTimeMs > 0 ? item.endTimeMs : now;
    const previous = words.at(-1);
    if (item.type === 'punctuation') {
      if (previous) {
        previous.text += item.content;
        previous.endMs = endMs;
      }
      continue;
    }
    const startMs = typeof item.startTimeMs === 'number' ? item.startTimeMs : endMs;
    words.push({ userId, text: item.content, startMs, endMs });
  }
  return { resultId: first.resultId, words };
}

const MAX_HELD_WORDS = 500;

/** The held words with `result` replacing any earlier version of it, oldest first. */
export function applyTranscriptResult(
  words: HeldCaptionWord[],
  result: TranscriptResult,
  now: number,
): HeldCaptionWord[] {
  const received = result.words.map((word) => ({ ...word, resultId: result.resultId, receivedAt: now }));
  return [...words.filter((word) => word.resultId !== result.resultId), ...received]
    .toSorted((first, second) => first.startMs - second.startMs)
    .slice(-MAX_HELD_WORDS);
}

// Slack's caption view starts a new line after this much silence from the same speaker.
const LINE_GAP_MS = 2000;

/** Consecutive words from one speaker, split by a change of speaker or a pause. */
export function captionLines(words: HeldCaptionWord[]): CaptionLine[] {
  const lines: (CaptionLine & { endMs: number })[] = [];
  for (const word of words) {
    const line = lines.at(-1);
    if (line && line.userId === word.userId && word.startMs - line.endMs < LINE_GAP_MS) {
      line.text += ` ${word.text}`;
      line.endMs = Math.max(line.endMs, word.endMs);
      line.updatedAt = Math.max(line.updatedAt, word.receivedAt);
      continue;
    }
    lines.push({
      key: `${word.userId}-${word.startMs}`,
      userId: word.userId,
      text: word.text,
      endMs: word.endMs,
      updatedAt: word.receivedAt,
    });
  }
  return lines.map(({ endMs: _endMs, ...line }) => line);
}
