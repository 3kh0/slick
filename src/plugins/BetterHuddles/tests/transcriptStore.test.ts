import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHUNK_MAX_CHARS, transcriptChunkPrefix, transcriptMetaKey } from '../transcript.ts';
import { createTranscriptStore, type TranscriptStorage } from '../transcriptStore.ts';

function memoryStorage(initial: Record<string, unknown> = {}) {
  const values = new Map<string, unknown>(Object.entries(initial).map(([key, value]) => [key, structuredClone(value)]));
  const writes: string[] = [];
  const storage: TranscriptStorage = {
    get: async <T>(key: string, fallback: T) => (values.has(key) ? (structuredClone(values.get(key)) as T) : fallback),
    set: async (key, value) => {
      writes.push(key);
      values.set(key, structuredClone(value));
      return true;
    },
    entries: async <T>(prefix: string) =>
      new Map([...values].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key, value as T])),
  };
  return { storage, values, writes };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const result = (resultId: string, text: string, isPartial = false, startMs = 1000) => ({
  resultId,
  isPartial,
  words: [{ userId: 'U1', text, startMs, endMs: startMs + 200 }],
});
const texts = (store: ReturnType<typeof createTranscriptStore>) =>
  store.current.get()?.entries.map((entry) => (entry.kind === 'speech' ? entry.text : entry.type));

describe('transcriptStore', () => {
  it('keeps final results and events, and writes them after a pause', async () => {
    const { storage, values } = memoryStorage();
    const store = createTranscriptStore({ storage, now: () => 10_000, saveDelayMs: 5 });
    store.open('R1', 'C1');
    store.addResult('R1', result('r1', 'Hel', true));
    store.addResult('R1', result('r1', 'Hello.'));
    store.addEvents('R1', [{ type: 'joined', userId: 'U2', detail: '' }], 1100);
    store.addResult('R2', result('r9', 'elsewhere'));
    assert.deepEqual(texts(store), ['Hello.', 'joined']);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const chunks = [...values.keys()].filter((key) => key.startsWith(transcriptChunkPrefix('R1')));
    assert.equal(chunks.length, 1);
    assert.deepEqual(values.get(transcriptMetaKey('R1')), {
      v: 1,
      roomId: 'R1',
      channelId: 'C1',
      startedAt: 10_000,
      updatedAt: 10_000,
    });
  });

  it('brings back what was said on an earlier visit, and adds the new visit beside it', async () => {
    const { storage, values } = memoryStorage();
    const first = createTranscriptStore({ storage, now: () => 1000, saveDelayMs: 1 });
    first.open('R1', 'C1');
    first.addResult('R1', result('r1', 'First visit.', false, 500));
    await first.flush();

    const second = createTranscriptStore({ storage, now: () => 5000, saveDelayMs: 1 });
    second.open('R1', 'C1');
    second.addResult('R1', result('r2', 'Second visit.', false, 4000));
    assert.equal(second.current.get()?.loaded, false);
    await tick();
    assert.equal(second.current.get()?.loaded, true);
    assert.deepEqual(texts(second), ['First visit.', 'Second visit.']);
    assert.equal(second.current.get()?.startedAt, 1000);
    await second.flush();
    const chunks = [...values.keys()].filter((key) => key.startsWith(transcriptChunkPrefix('R1')));
    assert.equal(chunks.length, 2);
  });

  it('rewrites only the newest chunk once one fills up', async () => {
    const { storage, writes } = memoryStorage();
    const store = createTranscriptStore({ storage, saveDelayMs: 1000 });
    store.open('R1', 'C1');
    const long = 'word '.repeat(2000);
    const perChunk = Math.floor(CHUNK_MAX_CHARS / long.length);
    for (let index = 0; index <= perChunk; index++) store.addResult('R1', result(`r${index}`, long, false, index));
    await store.flush();
    const chunkWrites = writes.filter((key) => key.startsWith(transcriptChunkPrefix('R1')));
    assert.equal(chunkWrites.length, 2);
    writes.length = 0;
    store.addResult('R1', result('last', 'short'));
    await store.flush();
    assert.deepEqual(
      writes.filter((key) => key.startsWith(transcriptChunkPrefix('R1'))),
      [chunkWrites[1]],
    );
  });

  it('says once when storage refuses a write', async () => {
    const warnings: string[] = [];
    const storage: TranscriptStorage = { ...memoryStorage().storage, set: async () => false };
    const store = createTranscriptStore({ storage, saveDelayMs: 1, warn: (message) => warnings.push(message) });
    store.open('R1', 'C1');
    store.addResult('R1', result('r1', 'one'));
    await store.flush();
    store.addResult('R1', result('r2', 'two'));
    await store.flush();
    assert.equal(warnings.length, 1);
  });
});
