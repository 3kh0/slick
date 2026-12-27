import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSendBlocks } from './parse.ts';
import { unparse } from './unparse.ts';

const fence = /(?:\n|^)[ \t]*;;;[ \t]*(.*)(?:\n|$)/i;
// Slack's composer splits a typed hex code out into its own `color` element
const color = { type: 'color', value: '#EC3750' };
const message = (...elements: object[]) => [{ type: 'rich_text', elements: [{ type: 'rich_text_section', elements }] }];
const text = (value: string) => ({ type: 'text', text: value });

test('hex codes stay in fenced blocks', () => {
  const [context] = parseSendBlocks(message(text(';;;context\nred is '), color, text(' ok\n;;;')), fence);
  assert.equal(context.elements[0].text, 'red is #EC3750 ok');

  const [button] = parseSendBlocks(message(text(';;;button\nPick '), color, text('\n;;;')), fence);
  assert.equal(button.elements[0].text.text, 'Pick #EC3750');
});

test('hex codes stay in custom JSON', () => {
  const blocks = parseSendBlocks(
    message(text(';;;json\n{"type":"header","text":{"type":"plain_text","text":"'), color, text('"}}\n;;;')),
    fence,
  );
  assert.deepEqual(blocks, [{ type: 'header', text: { type: 'plain_text', text: '#EC3750' } }]);
});

test('editing a message with blocks keeps the hex codes around them', () => {
  const ops = unparse(
    [...message(text('red is '), { ...color, style: { bold: true } }), { type: 'context', elements: [] }],
    ';;;',
    (value) => [{ insert: value }],
  );
  assert.deepEqual(ops.slice(0, 2), [
    { insert: 'red is ', attributes: undefined },
    { insert: '#EC3750', attributes: { bold: true } },
  ]);
});
