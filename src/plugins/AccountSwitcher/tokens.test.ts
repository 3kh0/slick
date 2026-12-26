import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cookieValue, isTokenPair, MAX_TOKEN_PAIRS, parseTokenPairs } from './tokens.ts';

const c = (n: number) => `xoxc-111-222-333-${n}abc`;
const d = (n: number) => `xoxd-AbC%2F${n}%3D`;

test('bulk lines accept brackets, quotes, spacing and either order', () => {
  const text = [
    `[${c(1)}],[${d(1)}]`,
    '',
    `# note`,
    `"${c(2)}", "${d(2)}"`,
    `${d(3)}\t${c(3)}`,
    `${c(4)};${d(4)}`,
  ].join('\n');
  const { pairs, errors } = parseTokenPairs(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    pairs,
    [1, 2, 3, 4].map((n) => ({ xoxc: c(n), xoxd: d(n) })),
  );
});

test('incomplete, doubled and repeated lines are reported with their line number', () => {
  const { pairs, lines, errors } = parseTokenPairs(
    [c(1), `${c(2)},${d(2)}`, d(3), 'junk', `${c(4)},${d(4)},${c(5)},${d(5)}`, `${c(2)},${d(2)}`].join('\n'),
  );
  assert.deepEqual(pairs, [{ xoxc: c(2), xoxd: d(2) }]);
  assert.deepEqual(lines, [2]);
  assert.deepEqual(
    errors.map((error) => error.line),
    [1, 3, 4, 5, 6],
  );
  assert.match(errors[4]!.message, /line 2/);
  assert.match(errors[0]!.message, /xoxd/);
  assert.match(errors[1]!.message, /xoxc/);
});

test('large pastes are capped', () => {
  const text = Array.from({ length: MAX_TOKEN_PAIRS + 3 }, (_, n) => `${c(n)},${d(n)}`).join('\n');
  const { pairs, lines, errors } = parseTokenPairs(text);
  assert.equal(pairs.length, MAX_TOKEN_PAIRS);
  assert.equal(lines.length, MAX_TOKEN_PAIRS);
  assert.equal(errors.length, 1);
});

test('decoded d cookies are URL-encoded, encoded ones are left alone', () => {
  assert.equal(cookieValue('xoxd-a%2Fb%3D'), 'xoxd-a%2Fb%3D');
  assert.equal(cookieValue('xoxd-a/b+c='), 'xoxd-a%2Fb%2Bc%3D');
  assert.ok(isTokenPair({ xoxc: c(1), xoxd: 'xoxd-a/b+c=' }));
  assert.ok(!isTokenPair({ xoxc: 'xoxp-1', xoxd: d(1) }));
  assert.ok(!isTokenPair({ xoxc: c(1), xoxd: 'xoxd-a b' }));
});
