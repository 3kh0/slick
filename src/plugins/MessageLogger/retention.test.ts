import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_EDITS_PER_MESSAGE, condense, mergeEntry, normalize, withEditView, type Edit } from './retention.ts';

const flood = (original: string, count: number): Edit[] => {
  const edits: Edit[] = [];
  let text = original;
  for (let i = 0; i < count; i++) {
    const next = i % 2 ? original : `${original}.`;
    edits.push({ oldText: text, newText: next });
    text = next;
  }
  return edits;
};

test('condense keeps short histories as they are', () => {
  const edits = [
    { oldText: 'a', newText: 'b' },
    { oldText: 'b', newText: 'c' },
  ];
  assert.deepEqual(condense(edits), edits);
});

test('condense drops edits that change nothing', () => {
  assert.deepEqual(
    condense([
      { oldText: 'a', newText: 'a' },
      { oldText: 'a', newText: 'b' },
    ]),
    [{ oldText: 'a', newText: 'b' }],
  );
});

test('condense keeps the original text through an edit flood', () => {
  const edits = [{ oldText: 'secret', newText: 'x0' }];
  for (let i = 1; i < 100; i++) edits.push({ oldText: `x${i - 1}`, newText: `x${i}` });
  const out = condense(edits);
  assert.equal(out.length, MAX_EDITS_PER_MESSAGE);
  assert.deepEqual(out[0], { oldText: 'secret', newText: 'x80' });
  assert.equal(out.at(-1)!.newText, 'x99');
  for (let i = 1; i < out.length; i++) assert.equal(out[i]!.oldText, out[i - 1]!.newText);
});

test('condense keeps the original when a flood flips back and forth', () => {
  const out = condense([{ oldText: 'secret', newText: 'hi' }, ...flood('hi', 101)]);
  assert.ok(out.length <= MAX_EDITS_PER_MESSAGE);
  assert.equal(out[0]!.oldText, 'secret');
});

test('condense never returns more than the cap', () => {
  for (let count = 0; count < 60; count++)
    assert.ok(condense(flood('hi', count)).length <= MAX_EDITS_PER_MESSAGE, `count ${count}`);
});

test('normalize condenses stored floods instead of dropping the oldest edits', () => {
  const entry = { edits: [{ oldText: 'secret', newText: 'x0' }, ...flood('x0', 40)] };
  assert.equal(normalize(entry), true);
  assert.equal(entry.edits[0]!.oldText, 'secret');
  assert.ok(entry.edits.length <= MAX_EDITS_PER_MESSAGE);
});

test('mergeEntry keeps the stored original when live edits overflow', () => {
  const merged = mergeEntry(
    { at: 1, edits: [{ oldText: 'secret', newText: 'x0' }] },
    { at: 2, edits: flood('x0', 40) },
  );
  assert.equal(merged.edits![0]!.oldText, 'secret');
  assert.ok(merged.edits!.length <= MAX_EDITS_PER_MESSAGE);
});

test('withEditView switches between full history, original only and hidden', () => {
  const entry: { at: number; edits?: Edit[]; originalOnly?: boolean } = {
    at: 1,
    edits: [{ oldText: 'secret', newText: 'hi' }],
  };
  const original = withEditView(entry, 'original');
  assert.equal(original.originalOnly, true);
  assert.equal(original.edits![0]!.hidden, undefined);
  const hidden = withEditView(original, 'hidden');
  assert.equal(hidden.originalOnly, undefined);
  assert.equal(hidden.edits![0]!.hidden, true);
  const full = withEditView(hidden, 'full');
  assert.deepEqual(full, entry);
});
