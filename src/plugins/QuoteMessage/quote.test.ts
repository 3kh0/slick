import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeltaOp } from '../../shared/delta.ts';
import { appendLink, appendQuote, linkLabel, pickComposer, quoteOps, writtenQuoteOps } from './quote.ts';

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
  assert.equal(pickComposer([main], { ...reply, container: 'Search' }), undefined);
});

test('quoteOps silences channel and group mentions but keeps people', () => {
  const mention = (id: string, label: string) => ({ insert: label, attributes: { slackmention: { id, label } } });
  const person = mention('U1', '@sam');
  assert.deepEqual(quoteOps([mention('BKchannel', '@channel'), mention('S1', '@team'), person, { insert: ' @here' }]), [
    { insert: '@\u200bchannel', attributes: {} },
    { insert: '@\u200bteam', attributes: {} },
    person,
    { insert: ' @\u200bhere' },
    quote,
  ]);
});

test('quoteOps keeps a heading’s emphasis', () => {
  assert.deepEqual(quoteOps([{ insert: 'Title' }, { insert: '\n', attributes: { header: 2 } }]), [
    { insert: 'Title', attributes: { bold: true } },
    quote,
  ]);
});

const text = (ops: DeltaOp[]) => ops.map((op) => (op as { insert?: unknown }).insert).join('');

test('writtenQuoteOps writes quotes, formatting, lists and code out as text', () => {
  const source = [
    { insert: 'big ', attributes: { bold: true } },
    { insert: 'site', attributes: { link: 'https://a.test' } },
    { insert: '\n\nitem' },
    { insert: '\n', attributes: { list: 'ordered', indent: 1 } },
    { insert: 'a **b**' },
    { insert: '\n', attributes: { 'code-block': true } },
    { insert: 'c' },
    { insert: '\n', attributes: { 'code-block': true } },
  ];
  assert.equal(
    text(writtenQuoteOps(source, 'markdown')),
    '> **big** [site](https://a.test)\n> \n>   1. item\n> ```\n> a **b**\n> c\n> ```\n',
  );
  assert.match(text(writtenQuoteOps(source, 'mrkdwn')), /^> \*big\* site \(https:\/\/a\.test\)\n/);
});

test('appendQuote leaves a blank line after a Markdown quote', () => {
  const written = [{ insert: '> hi\n' }];
  assert.deepEqual(appendQuote([newline], written, 'markdown'), { ops: [...written, newline], cursor: 6 });
});

test('quoteOps silences unresolved mentions and any spelling of a broadcast', () => {
  const unresolved = { insert: '@channel', attributes: { slackmention: { id: 'UNVERIFIED' } } };
  const nameless = { insert: '@team', attributes: { slackmention: {} } };
  assert.deepEqual(quoteOps([unresolved, nameless, { insert: ' @HERE <!channel>' }]), [
    { insert: '@\u200bchannel', attributes: {} },
    { insert: '@\u200bteam', attributes: {} },
    { insert: ' @\u200bHERE <\u200b!channel>' },
    quote,
  ]);
});

test('quoteOps silences a broadcast split by formatting', () => {
  assert.deepEqual(
    quoteOps([{ insert: '@cha' }, { insert: 'nnel <', attributes: { bold: true } }, { insert: '!here>' }]),
    [{ insert: '@\u200bcha' }, { insert: 'nnel <\u200b', attributes: { bold: true } }, { insert: '!here>' }, quote],
  );
});

test('writtenQuoteOps encodes a broadcast hidden in a link', () => {
  const source = [{ insert: 'docs', attributes: { link: 'https://a.test/@here<!channel>' } }];
  assert.equal(text(writtenQuoteOps(source, 'markdown')), '> [docs](https://a.test/%40here%3C!channel>)\n');
});

test('a broadcast running into other text is still silenced once marks split it off', () => {
  const source = [{ insert: '@channel', attributes: { bold: true } }, { insert: 's' }];
  assert.equal(text(writtenQuoteOps(source, 'markdown')), '> **@\u200bchannel**s\n');
  assert.equal(text(writtenQuoteOps(source, 'mrkdwn')), '> *@\u200bchannel*s\n');
});

test('appendQuote clears formatting on an empty reply line', () => {
  for (const attributes of [{ list: 'bullet', indent: 1 }, { 'code-block': true }, { blockquote: true }]) {
    assert.deepEqual(appendQuote([{ insert: '\n', attributes }], hi), {
      ops: [...hi, { retain: 1, attributes: Object.fromEntries(Object.keys(attributes).map((key) => [key, null])) }],
      cursor: 3,
    });
  }
});

test('Markdown keeps literal markup separate from formatting and code', () => {
  const source = [
    { insert: '**literal** [label](url) ' },
    { insert: 'a_b', attributes: { bold: true } },
    { insert: ' a_b', attributes: { code: true } },
  ];
  assert.equal(text(writtenQuoteOps(source, 'markdown')), '> \\*\\*literal\\*\\* \\[label\\](url) **a\\_b** `a_b`\n');
});

test('appendLink adds the link after what is typed, with one space between', () => {
  const url = 'https://a.slack.com/archives/C1/p1';
  const link = { insert: url, attributes: { link: url } };
  const space = { insert: ' ' };
  assert.deepEqual(appendLink([newline], url), { ops: [link, space], cursor: url.length + 1 });
  assert.deepEqual(appendLink([{ insert: 'see\n' }], url), {
    ops: [{ retain: 3 }, space, link, space],
    cursor: url.length + 5,
  });
  assert.deepEqual(appendLink([{ insert: 'see \n' }], url).ops, [{ retain: 4 }, link, space]);
  // On the empty line under a quote it needs no space.
  assert.deepEqual(appendLink([{ insert: 'hi' }, quote, newline], url).ops, [{ retain: 3 }, link, space]);
  assert.deepEqual(appendLink([newline], url, 'markdown').ops, [{ insert: url }, space]);
});

test('appendLink shows who and where when it knows, and the bare link in plain-text composers', () => {
  const url = 'https://a.slack.com/archives/C1/p1';
  const label = linkLabel('izie', 'slick')!;
  assert.equal(label, '@izie in #slick');
  assert.equal(linkLabel('izie'), '@izie');
  assert.equal(linkLabel(undefined, 'slick'), 'message in #slick');
  assert.equal(linkLabel(), undefined);
  const rich = appendLink([newline], url, 'rich', label);
  assert.deepEqual(rich.ops[0], { insert: label, attributes: { link: url } });
  assert.equal(rich.cursor, label.length + 1);
  assert.deepEqual(appendLink([newline], url, 'mrkdwn', label).ops[0], { insert: url });
});
