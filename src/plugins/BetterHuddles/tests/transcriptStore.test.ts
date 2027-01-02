import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTranscriptStore } from '../transcriptStore.ts';

const result = (resultId: string, text: string, isPartial = false, startMs = 1000) => ({
  resultId,
  isPartial,
  words: [{ userId: 'U1', text, startMs, endMs: startMs + 200 }],
});
const texts = (store: ReturnType<typeof createTranscriptStore>) =>
  store.current.get()?.entries.map((entry) => (entry.kind === 'speech' ? entry.text : entry.type));

describe('transcriptStore', () => {
  it('keeps final results and events for the huddle you are in', () => {
    const store = createTranscriptStore({ now: () => 10_000 });
    store.start('R1', 'C1');
    store.addResult('R1', result('r1', 'Hel', true));
    store.addResult('R1', result('r1', 'Hello.'));
    store.addEvents('R1', [{ type: 'joined', userId: 'U2', detail: '' }], 1100);
    store.addResult('R2', result('r9', 'elsewhere'));
    assert.deepEqual(texts(store), ['Hello.', 'joined']);
    assert.equal(store.current.get()?.startedAt, 10_000);
  });

  it('starts empty every time you join, even the same huddle', () => {
    const store = createTranscriptStore();
    store.start('R1', 'C1');
    store.addResult('R1', result('r1', 'First visit.'));
    store.start('R1', 'C1');
    assert.deepEqual(texts(store), []);
    store.addResult('R1', result('r1', 'Second visit.'));
    assert.deepEqual(texts(store), ['Second visit.']);
  });

  it('ignores a result Chime sends twice', () => {
    const store = createTranscriptStore();
    store.start('R1', 'C1');
    store.addResult('R1', result('r1', 'Once.'));
    store.addResult('R1', result('r1', 'Once.'));
    assert.deepEqual(texts(store), ['Once.']);
  });
});
