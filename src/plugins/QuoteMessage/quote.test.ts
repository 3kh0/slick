import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendQuote, buttonSlot, pickComposer, quoteOps } from './quote.ts';

const newline = { insert: '\n' };
const quote = { insert: '\n', attributes: { blockquote: true } };

test('quoteOps quotes every line, blank ones included, and keeps inline formatting', () => {
  const emoji = { insert: { slackemoji: { text: ':wave:' } } };
  assert.deepEqual(quoteOps([{ insert: 'one\n\ntwo ' }, { insert: 'bold', attributes: { bold: true } }, emoji]), [
    { insert: 'one' },
    quote,
    quote,
    { insert: 'two ' },
    { insert: 'bold', attributes: { bold: true } },
    emoji,
    quote,
  ]);
});

test('quoteOps quotes lists and code blocks without losing their format', () => {
  assert.deepEqual(
    quoteOps([
      { insert: 'item' },
      { insert: '\n', attributes: { list: 'bullet', indent: 1 } },
      { insert: 'code' },
      { insert: '\n', attributes: { 'code-block': true } },
      { insert: 'old quote' },
      quote,
    ]),
    [
      { insert: 'item' },
      { insert: '\n', attributes: { list: 'bullet', indent: 1, border: 1 } },
      { insert: 'code' },
      { insert: '\n', attributes: { 'code-block': true, border: 1 } },
      { insert: 'old quote' },
      quote,
    ],
  );
});

test('quoteOps drops trailing blank lines and returns nothing for an empty message', () => {
  assert.deepEqual(quoteOps([{ insert: 'hi\n\n\n' }]), [{ insert: 'hi' }, quote]);
  assert.deepEqual(quoteOps([{ insert: '\n' }]), []);
  assert.deepEqual(quoteOps([]), []);
});

const hi = [{ insert: 'hi' }, quote];

test('appendQuote puts an empty draft’s cursor on the line under the quote', () => {
  assert.deepEqual(appendQuote([newline], hi), { ops: hi, cursor: 3 });
});

test('appendQuote adds the quote after what is already typed', () => {
  assert.deepEqual(appendQuote([{ insert: 'yes\n' }], hi), { ops: [{ retain: 4 }, ...hi, newline], cursor: 7 });
});

test('appendQuote reuses an empty last line', () => {
  assert.deepEqual(appendQuote([{ insert: 'yes\n\n' }], hi), { ops: [{ retain: 4 }, ...hi], cursor: 7 });
});

test('appendQuote keeps a second quote separate from the first', () => {
  const first = [{ insert: 'a' }, quote];
  assert.deepEqual(appendQuote(first, hi), { ops: [{ retain: 2 }, newline, ...hi, newline], cursor: 6 });
  // An empty line already separates them, so it's kept as the separator.
  assert.deepEqual(appendQuote([...first, newline], hi), { ops: [{ retain: 3 }, ...hi, newline], cursor: 6 });
});

test('pickComposer replies where the message was clicked', () => {
  const main = { channelId: 'C1' };
  const thread = { channelId: 'C1', threadTs: '1.0' };
  const all = [{ channelId: 'C2' }, main, thread];
  const reply = { channelId: 'C1', ts: '2.0', threadTs: '1.0' };
  assert.equal(pickComposer(all, { channelId: 'C1', ts: '1.0', container: 'Channel' }), main);
  assert.equal(pickComposer(all, { channelId: 'C1', ts: '1.0', container: 'Thread' }), thread);
  assert.equal(pickComposer(all, { ...reply, container: 'Threads' }), thread);
  // A reply also sent to the channel is quoted in the channel when clicked there.
  assert.equal(pickComposer(all, { ...reply, container: 'Channel' }), main);
  assert.equal(pickComposer(all, reply), thread);
  assert.equal(pickComposer(all, { channelId: 'C1', ts: '1.0', threadTs: '1.0' }), main);
  assert.equal(pickComposer([main], { ...reply, container: 'Thread' }), undefined);
  assert.equal(pickComposer(all, { channelId: 'C3', ts: '1.0' }), undefined);
});

test('buttonSlot puts the button after reply in thread, then add reaction, then before the overflow menu', () => {
  const keys = ['.0', '.1:$add_reaction_button', '.1:$comment_button', '.1:$share_message_button', '.2'];
  assert.equal(buttonSlot(keys), 3);
  assert.equal(buttonSlot(keys.filter((key) => !key.includes('comment'))), 2);
  assert.equal(buttonSlot(['.0', '.1:$share_message_button', '.2']), 2);
  assert.equal(buttonSlot([]), 0);
});
