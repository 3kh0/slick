import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanZalgo } from './clean.ts';

const marks = (count: number) => '\u0301'.repeat(count);

test('caps stacked combining marks', () => {
  assert.equal(cleanZalgo(`o${marks(80)}k`), `o${marks(3)}k`);
});

test('caps stacks of script-specific marks', () => {
  assert.equal(cleanZalgo(`\u0E01${'\u0E47'.repeat(80)}`), `\u0E01${'\u0E47'.repeat(8)}`);
});

test('leaves ordinary text alone', () => {
  const burmese = ['\u1000\u103C\u102D\u102F\u1038', '\u1015\u103C\u102F\u1036\u1038'];
  const hebrew = '\u05E9\u05BC\u05C1\u05B8\u0596\u05BD';
  for (const text of [...burmese, hebrew, 'Tiếng Việt'.normalize('NFD'), 'ที่นี่', 'हिन्दी', '1\uFE0F\u20E3'])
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
