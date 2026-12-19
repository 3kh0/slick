// Live captions. Slack's rooms.startTranscription turns on Chime's meeting
// transcription, which sends every attendee the same stream of results; a
// result is re-sent (with the same id) as Chime refines it, until a final
// version with `isPartial: false`.

/** One spoken word, with any punctuation that follows it. */
export interface CaptionWord {
  userId: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface TranscriptResult {
  resultId: string;
  /** Chime may still change this result's words. */
  isPartial: boolean;
  /** The language Chime heard (only with language identification), like `en-US`. */
  languageCode?: string;
  words: CaptionWord[];
}

export type TranscriptionState = 'started' | 'interrupted' | 'resumed' | 'stopped' | 'failed';

/** A change in the meeting's transcription, which Chime announces to everyone in it. */
export interface TranscriptionStatus {
  state: TranscriptionState;
  /** The language captions are being generated in, like `en-US`, when Chime says. */
  languageCode: string | null;
  message: string;
}

/** A word as kept in the call: which result it came from, when that result last arrived, and whether it may still change. */
export interface HeldCaptionWord extends CaptionWord {
  resultId: string;
  receivedAt: number;
  partial: boolean;
}

export interface CaptionLineWord {
  text: string;
  partial: boolean;
}

export interface CaptionLine {
  key: string;
  userId: string;
  words: CaptionLineWord[];
  /** When the first word was said. */
  startMs: number;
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

const TRANSCRIPTION_STATES = new Set<string>(['started', 'interrupted', 'resumed', 'stopped', 'failed']);

/** The language in a status event's `transcriptionConfiguration` (Chime's StartMeetingTranscription settings, as JSON). */
function configuredLanguage(configuration: unknown): string | null {
  if (typeof configuration !== 'string' || !configuration) return null;
  try {
    const settings = JSON.parse(configuration) as Record<string, Record<string, unknown> | undefined>;
    const engine = settings.EngineTranscribeSettings ?? settings.EngineTranscribeMedicalSettings;
    const code = engine?.LanguageCode;
    return typeof code === 'string' && code ? code : null;
  } catch {
    return null;
  }
}

/** A Chime transcription status event (started, stopped, failed…), or null for anything else. */
export function transcriptionStatusFrom(event: unknown): TranscriptionStatus | null {
  if (!event || typeof event !== 'object' || !('type' in event)) return null;
  const { type, transcriptionConfiguration, message } = event as Record<string, unknown>;
  if (typeof type !== 'string' || !TRANSCRIPTION_STATES.has(type)) return null;
  return {
    state: type as TranscriptionState,
    languageCode: configuredLanguage(transcriptionConfiguration),
    message: typeof message === 'string' ? message : '',
  };
}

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
  const languageCode = typeof first.languageCode === 'string' && first.languageCode ? first.languageCode : undefined;
  return {
    resultId: first.resultId,
    // Results without the flag are treated as final, so nothing stays underlined forever.
    isPartial: first.isPartial === true,
    ...(languageCode && { languageCode }),
    words,
  };
}

const MAX_HELD_WORDS = 500;

/** The held words with `result` replacing any earlier version of it, oldest first. */
export function applyTranscriptResult(
  words: HeldCaptionWord[],
  result: TranscriptResult,
  now: number,
): HeldCaptionWord[] {
  const received = result.words.map((word) => ({
    ...word,
    resultId: result.resultId,
    receivedAt: now,
    partial: result.isPartial,
  }));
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
    const shown = { text: word.text, partial: word.partial };
    if (line && line.userId === word.userId && word.startMs - line.endMs < LINE_GAP_MS) {
      line.words.push(shown);
      line.endMs = Math.max(line.endMs, word.endMs);
      line.updatedAt = Math.max(line.updatedAt, word.receivedAt);
      continue;
    }
    lines.push({
      key: `${word.userId}-${word.startMs}`,
      userId: word.userId,
      words: [shown],
      startMs: word.startMs,
      endMs: word.endMs,
      updatedAt: word.receivedAt,
    });
  }
  return lines.map(({ endMs: _endMs, ...line }) => line);
}

/** How many lines the captions over the call show; older ones scroll away as people keep talking. */
export const OVERLAY_LINES = 3;

/** The newest lines said since captions were turned on (`since`, Date.now()). */
export function overlayLines(words: HeldCaptionWord[], since: number, count = OVERLAY_LINES): CaptionLine[] {
  return captionLines(words.filter((word) => word.receivedAt >= since)).slice(-count);
}

/** Words of results Chime hasn't finished yet, the ones still being said. */
export function partialWords(words: HeldCaptionWord[]): HeldCaptionWord[] {
  return words.filter((word) => word.partial);
}

/** Runs of plain words, with only the word being said right now (the last, while unfinished) marked partial. */
export function captionRuns(words: readonly CaptionLineWord[]): CaptionLineWord[] {
  const runs: CaptionLineWord[] = [];
  words.forEach((word, index) => {
    const partial = word.partial && index === words.length - 1;
    const run = runs.at(-1);
    if (run && run.partial === partial) run.text += ` ${word.text}`;
    else runs.push({ text: word.text, partial });
  });
  return runs;
}
