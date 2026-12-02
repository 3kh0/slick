import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flipOps, flipText } from './flip.ts';

test('flips and reverses text', () => {
  assert.equal(flipText("G'day mate!"), '¡ǝʇɐɯ ʎɐp,⅁');
  assert.equal(flipText('👍 2'), 'ᄅ 👎');
});

test('flipping twice gives the text back', () => {
  for (const text of ['hello world', 'abc (1) [2]', 'é ü']) assert.equal(flipText(flipText(text)), text);
});

test('reverses lines and keeps mentions, emoji and code as they are', () => {
  const mention = { insert: { slackmention: { id: 'U1' } } };
  const ops = [
    { insert: 'hi ' },
    mention,
    { insert: ' ', attributes: { slackmention: true } },
    { insert: '\nab' },
    { insert: 'x()', attributes: { code: true } },
    { insert: '\n' },
  ];
  assert.deepEqual(flipOps(ops), [
    { insert: 'x()', attributes: { code: true } },
    { insert: 'qɐ' },
    { insert: '\n' },
    { insert: ' ', attributes: { slackmention: true } },
    mention,
    { insert: ' ᴉɥ' },
    { insert: '\n' },
  ]);
});

test('leaves partial deltas and blank documents alone', () => {
  assert.equal(flipOps([{ retain: 3 } as never]), null);
  assert.equal(flipOps([{ insert: '\n' }]), null);
});
