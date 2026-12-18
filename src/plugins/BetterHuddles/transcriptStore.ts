// The transcript of the huddle you're in: loaded from plugin storage when you
// join, appended to as people talk, written back a few seconds after changes.

import type { TranscriptResult } from './captions.ts';
import type { CallEvent } from './callEvents.ts';
import {
  byTime,
  CHUNK_MAX_CHARS,
  decodeChunk,
  encodeEntry,
  parseMeta,
  speechEntries,
  storedSize,
  TRANSCRIPT_FORMAT,
  transcriptChunkKey,
  transcriptChunkPrefix,
  transcriptMetaKey,
  type StoredChunk,
  type TranscriptEntry,
  type TranscriptMeta,
} from './transcript.ts';
import { createValueStore } from './valueStore.ts';

export interface TranscriptStorage {
  get<T>(key: string, fallback: T): Promise<T>;
  set(key: string, value: unknown): Promise<boolean>;
  entries<T>(prefix: string): Promise<Map<string, T>>;
}

export interface Transcript {
  roomId: string;
  channelId: string;
  startedAt: number;
  /** Oldest first. */
  entries: TranscriptEntry[];
  /** Earlier visits have been read from storage. */
  loaded: boolean;
}

export const SAVE_DELAY_MS = 3000;

interface Room {
  roomId: string;
  channelId: string;
  startedAt: number;
  visit: string;
  earlier: TranscriptEntry[];
  loaded: boolean;
  chunks: TranscriptEntry[][];
  sizes: number[];
  dirty: Set<number>;
  ids: Set<string>;
  metaDirty: boolean;
}

export function createTranscriptStore({
  storage,
  now = Date.now,
  saveDelayMs = SAVE_DELAY_MS,
  warn = (message: string) => console.warn(`[slick] [Better Huddles] ${message}`),
}: {
  storage: TranscriptStorage;
  now?: () => number;
  saveDelayMs?: number;
  warn?: (message: string) => void;
}) {
  const current = createValueStore<Transcript | null>(null);
  let room: Room | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<void> = Promise.resolve();
  let eventCount = 0;
  let warned = false;

  const publish = () => {
    if (!room) return current.set(null);
    current.set({
      roomId: room.roomId,
      channelId: room.channelId,
      startedAt: room.startedAt,
      entries: byTime([...room.earlier, ...room.chunks.flat()]),
      loaded: room.loaded,
    });
  };

  async function write(target: Room): Promise<void> {
    const dirty = [...target.dirty];
    target.dirty.clear();
    const writes = dirty.map((index) =>
      storage.set(transcriptChunkKey(target.roomId, target.visit, index), {
        v: TRANSCRIPT_FORMAT,
        entries: target.chunks[index].map(encodeEntry),
      } satisfies StoredChunk),
    );
    if (target.metaDirty || dirty.length) {
      target.metaDirty = false;
      writes.push(
        storage.set(transcriptMetaKey(target.roomId), {
          v: TRANSCRIPT_FORMAT,
          roomId: target.roomId,
          channelId: target.channelId,
          startedAt: target.startedAt,
          updatedAt: now(),
        } satisfies TranscriptMeta),
      );
    }
    const saved = await Promise.all(writes).catch(() => [false]);
    if (saved.every(Boolean) || warned) return;
    warned = true;
    warn("the huddle's transcript couldn't be saved (storage full?)");
  }

  /** Writes what changed now instead of waiting. */
  function flush(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = null;
    const target = room;
    if (target && (target.dirty.size || target.metaDirty)) saving = saving.then(() => write(target));
    return saving;
  }

  function scheduleSave(): void {
    timer ??= setTimeout(() => void flush(), saveDelayMs);
  }

  async function load(target: Room): Promise<void> {
    const [meta, chunks] = await Promise.all([
      storage.get<unknown>(transcriptMetaKey(target.roomId), null).catch(() => null),
      storage.entries<unknown>(transcriptChunkPrefix(target.roomId)).catch(() => new Map<string, unknown>()),
    ]);
    if (room !== target) return;
    const earlier = parseMeta(meta);
    if (earlier && earlier.startedAt < target.startedAt) target.startedAt = earlier.startedAt;
    if (earlier?.channelId && !target.channelId) target.channelId = earlier.channelId;
    target.earlier = [...chunks.values()]
      .flatMap(decodeChunk)
      .filter((entry) => !target.ids.has(entry.id) && (target.ids.add(entry.id), true));
    target.loaded = true;
    publish();
  }

  /** Switches to a huddle's transcript, keeping what's been said in it before. */
  function open(roomId: string, channelId: string): void {
    if (room?.roomId === roomId) return;
    void flush();
    if (!roomId) {
      room = null;
      return publish();
    }
    const startedAt = now();
    room = {
      roomId,
      channelId,
      startedAt,
      visit: startedAt.toString(36),
      earlier: [],
      loaded: false,
      chunks: [[]],
      sizes: [0],
      dirty: new Set(),
      ids: new Set(),
      metaDirty: true,
    };
    publish();
    const target = room;
    load(target).catch((error) => {
      warn(`the huddle's earlier transcript couldn't be read: ${(error as Error).message}`);
      if (room !== target) return;
      target.loaded = true;
      publish();
    });
  }

  function add(roomId: string, entries: TranscriptEntry[]): void {
    const target = room;
    if (!target || target.roomId !== roomId || !entries.length) return;
    for (const entry of entries) {
      if (target.ids.has(entry.id)) continue;
      target.ids.add(entry.id);
      const size = storedSize(entry);
      let index = target.chunks.length - 1;
      if (target.sizes[index] && target.sizes[index] + size > CHUNK_MAX_CHARS) {
        target.chunks.push([]);
        target.sizes.push(0);
        index++;
      }
      target.chunks[index].push(entry);
      target.sizes[index] += size;
      target.dirty.add(index);
    }
    publish();
    scheduleSave();
  }

  return {
    current,
    open,
    flush,
    /** Keeps a caption result once Chime has finished it. */
    addResult(roomId: string, result: TranscriptResult): void {
      if (!result.isPartial) add(roomId, speechEntries(result));
    },
    addEvents(roomId: string, events: CallEvent[], at = now()): void {
      add(
        roomId,
        events.map((event) => ({
          kind: 'event',
          id: `e${at.toString(36)}-${(eventCount++).toString(36)}-${room?.visit ?? ''}`,
          at,
          ...event,
        })),
      );
    },
  };
}

export type TranscriptStore = ReturnType<typeof createTranscriptStore>;
