import assert from 'node:assert/strict';
import { it } from 'node:test';
import { steadySpeakers } from '../steadySpeakers.ts';

it('waits for more than a cough before showing someone', () => {
  const update = steadySpeakers();
  assert.deepEqual(update(['A'], 0), { speakers: [], next: 300 });
  assert.deepEqual(update([], 100), { speakers: [], next: 1000 });
  assert.deepEqual(update([], 1100), { speakers: [], next: Infinity });
  assert.deepEqual(update(['A'], 2000), { speakers: [], next: 300 });
  assert.deepEqual(update(['A'], 2300), { speakers: ['A'], next: Infinity });
});

it('keeps someone through short pauses, then lets them go', () => {
  const update = steadySpeakers();
  update(['A'], 0);
  update(['A'], 300);
  assert.deepEqual(update([], 500), { speakers: ['A'], next: 1000 });
  assert.deepEqual(update(['A'], 1400), { speakers: ['A'], next: Infinity });
  assert.deepEqual(update([], 2000), { speakers: ['A'], next: 1000 });
  assert.deepEqual(update([], 3000), { speakers: [], next: Infinity });
});

it('shows someone who talks in short bursts', () => {
  const update = steadySpeakers();
  update(['A'], 0);
  update([], 100);
  assert.deepEqual(update(['A'], 400).speakers, ['A']);
});

it('keeps people in order while they take turns', () => {
  const update = steadySpeakers();
  update(['A'], 0);
  update(['A'], 300);
  update(['B'], 400);
  assert.deepEqual(update(['B'], 700).speakers, ['A', 'B']);
  assert.deepEqual(update(['B', 'A'], 800).speakers, ['A', 'B']);
});
