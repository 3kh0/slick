import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanZalgo } from './clean.ts';

const marks = (count: number) => '\u0301'.repeat(count);

test('caps stacked combining marks', () => {
  assert.equal(cleanZalgo(`o${marks(80)}k`), `o${marks(3)}k`);
});

test('leaves ordinary text alone', () => {
  for (const text of ['Tiếng Việt'.normalize('NFD'), 'ที่นี่', 'हिन्दी', '1\uFE0F\u20E3'])
    assert.equal(cleanZalgo(text), text);
});

test('copies only what changes, without mutating the original', () => {
  const member = { profile: { title: `a${marks(9)}`, fields: { X1: { value: `b${marks(9)}` } } }, teams: ['T1'] };
  const cleaned = cleanZalgo(member);
  assert.equal(cleaned.profile.title, `a${marks(3)}`);
  assert.equal(cleaned.profile.fields.X1.value, `b${marks(3)}`);
  assert.equal(cleaned.teams, member.teams);
  assert.equal(member.profile.title, `a${marks(9)}`);
  assert.equal(cleanZalgo(cleaned), cleaned);
});
