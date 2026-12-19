// The transcript of the huddle session you're in, kept in memory: every time you
// join, it starts empty, and nothing is written to storage.

import type { TranscriptResult } from './captions.ts';
import type { CallEvent } from './callEvents.ts';
import { byTime, speechEntries, type TranscriptEntry } from './transcript.ts';
import { createValueStore } from './valueStore.ts';

export interface Transcript {
  roomId: string;
  channelId: string;
  startedAt: number;
  /** Oldest first. */
  entries: TranscriptEntry[];
}

export function createTranscriptStore({ now = Date.now }: { now?: () => number } = {}) {
  const current = createValueStore<Transcript | null>(null);
  const ids = new Set<string>();
  let session = '';
  let eventCount = 0;

  function add(roomId: string, entries: TranscriptEntry[]): void {
    const transcript = current.get();
    if (!transcript || transcript.roomId !== roomId) return;
    const fresh = entries.filter((entry) => !ids.has(entry.id) && (ids.add(entry.id), true));
    if (fresh.length) current.set({ ...transcript, entries: byTime([...transcript.entries, ...fresh]) });
  }

  return {
    current,
    /** A new session in a huddle: starts an empty transcript. */
    start(roomId: string, channelId: string): void {
      ids.clear();
      const startedAt = now();
      session = startedAt.toString(36);
      current.set(roomId ? { roomId, channelId, startedAt, entries: [] } : null);
    },
    /** Keeps a caption result once Chime has finished it. */
    addResult(roomId: string, result: TranscriptResult): void {
      if (!result.isPartial) add(roomId, speechEntries(result));
    },
    addEvents(roomId: string, events: CallEvent[], at = now()): void {
      add(
        roomId,
        events.map((event) => ({
          kind: 'event',
          id: `e${at.toString(36)}-${(eventCount++).toString(36)}-${session}`,
          at,
          ...event,
        })),
      );
    },
  };
}

export type TranscriptStore = ReturnType<typeof createTranscriptStore>;
