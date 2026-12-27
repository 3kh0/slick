import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSendBlocks } from './parse.ts';

const fence = /(?:\n|^)[ \t]*;;;[ \t]*(.*)(?:\n|$)/i;
const message = (text: string) => [
  {
    type: 'rich_text',
    block_id: 'original',
    elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text }] }],
  },
];

test('ordinary messages and malformed fences pass through unchanged', () => {
  for (const text of [
    'one\ntwo',
    ';;;unknown\nhello',
    ';;;context\nhello\n;;;+typo\nworld\n;;;',
    ';;;section\nA\n;;;&button\nB\n;;;&button\nC\n;;;',
  ]) {
    const blocks = message(text);
    assert.equal(parseSendBlocks(blocks, fence), blocks);
  }
});

test('context fences convert once', () => {
  const blocks = parseSendBlocks(message(';;;context\nhello\n;;;'), fence);
  assert.deepEqual(blocks, [{ type: 'context', elements: [{ type: 'mrkdwn', text: 'hello' }] }]);
  assert.equal(parseSendBlocks(blocks, fence), blocks);
});
