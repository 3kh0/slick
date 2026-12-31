import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeltaOp } from '$slick';
import { parseMarkdown, transformOps, type MarkdownConfig } from './markdown.ts';

const all: MarkdownConfig = { bold: true, italic: true, strike: true, code: true, links: true };
const parse = (text: string) => parseMarkdown(text, {}, all);

test('parses each marker and nested emphasis', () => {
  assert.deepEqual(parse('**bold** __also__ ~~gone~~ `code` *ital* _too_'), [
    { insert: 'bold', attributes: { bold: true } },
    { insert: ' ' },
    { insert: 'also', attributes: { bold: true } },
    { insert: ' ' },
    { insert: 'gone', attributes: { strike: true } },
    { insert: ' ' },
    { insert: 'code', attributes: { code: true } },
    { insert: ' ' },
    { insert: 'ital', attributes: { italic: true } },
    { insert: ' ' },
    { insert: 'too', attributes: { italic: true } },
  ]);
  assert.deepEqual(parse('**bold *and italic***'), [
    { insert: 'bold ', attributes: { bold: true } },
    { insert: 'and italic', attributes: { bold: true, italic: true } },
  ]);
});

test('respects emphasis boundaries and escapes', () => {
  assert.deepEqual(parse('snake_case_identifier'), [{ insert: 'snake_case_identifier' }]);
  assert.deepEqual(parse('a * b * c'), [{ insert: 'a * b * c' }]);
  assert.deepEqual(parse('\\*literal\\*'), [{ insert: '*literal*' }]);
});

test('code suppresses nested formatting', () => {
  assert.deepEqual(parse('`**literal**`'), [{ insert: '**literal**', attributes: { code: true } }]);
});

test('links support balanced parentheses in URLs', () => {
  assert.deepEqual(parse('[docs](https://example.test/a_(b))'), [
    { insert: 'docs', attributes: { link: 'https://example.test/a_(b)' } },
  ]);
});

test('preserves active attributes', () => {
  assert.deepEqual(parseMarkdown('**bold**', { italic: true }, all), [
    { insert: 'bold', attributes: { italic: true, bold: true } },
  ]);
});

test('passes code blocks, embeds, and plain ops through by reference', () => {
  const block: DeltaOp = { insert: '**literal**', attributes: { 'code-block': true } };
  const mention = { insert: { mention: 'U123' } } satisfies DeltaOp;
  const plain: DeltaOp = { insert: 'hello' };
  const input = [block, mention, plain];
  const output = transformOps(input, all);
  assert.equal(output, input);
  assert.equal(output[0], block);
  assert.equal(output[1], mention);
  assert.equal(output[2], plain);
});

test('disabled syntax remains literal', () => {
  assert.deepEqual(parseMarkdown('**bold** *italic*', {}, { ...all, bold: false }), [
    { insert: '**bold** ' },
    { insert: 'italic', attributes: { italic: true } },
  ]);
});

test('leaves code block lines alone, which Quill marks on their newline', () => {
  const input: DeltaOp[] = [{ insert: '**x** __init__' }, { insert: '\n', attributes: { 'code-block': true } }];
  assert.equal(transformOps(input, all), input);
  assert.deepEqual(transformOps([{ insert: '**bold**\n**code**' }, input[1]], all), [
    { insert: 'bold', attributes: { bold: true } },
    { insert: '\n' },
    { insert: '**code**' },
    input[1],
  ]);
});

test('leaves markers inside URLs alone', () => {
  for (const text of [
    'https://github.com/pallets/flask/blob/main/src/flask/__init__.py',
    'https://example.test/_next_/static',
    'https://example.test/?q=*foo*&r=~~bar~~',
    'www.example.test/__tests__/a',
    'example.test/_drafts_/a',
  ])
    assert.deepEqual(parse(text), [{ insert: text }]);
});

test('still formats around a URL', () => {
  for (const [marker, attribute] of [
    ['**', 'bold'],
    ['__', 'bold'],
    ['_', 'italic'],
    ['~~', 'strike'],
  ])
    assert.deepEqual(parse(`${marker}see https://example.test/a_b${marker}`), [
      { insert: 'see https://example.test/a_b', attributes: { [attribute]: true } },
    ]);
});

test('double underscores inside a word are literal', () => {
  assert.deepEqual(parse('my__init__file'), [{ insert: 'my__init__file' }]);
});

test('distinguishes surrounding parentheses from parentheses in a URL', () => {
  for (const url of ['https://example.test/a', 'example.test/wiki/Foo_(bar)', 'https://example.test/(a**b**)/c']) {
    assert.deepEqual(parse(`(**see ${url}**).`), [
      { insert: '(' },
      { insert: `see ${url}`, attributes: { bold: true } },
      { insert: ').' },
    ]);
  }
  assert.deepEqual(parse('**see https://example.test/a**—ok'), [
    { insert: 'see https://example.test/a', attributes: { bold: true } },
    { insert: '—ok' },
  ]);
});

test('trailing URL markers cannot open emphasis in the following prose', () => {
  for (const marker of ['*', '**', '_', '__', '~~']) {
    const prefix = `https://example.test/?q=${marker}, then `;
    assert.deepEqual(parse(`${prefix}${marker}next${marker}`), [
      { insert: prefix },
      { insert: 'next', attributes: { [marker === '~~' ? 'strike' : marker.length === 2 ? 'bold' : 'italic']: true } },
    ]);
  }
});

test('protects markers after ports and dashes', () => {
  for (const text of [
    'example.test:8080/__init__.py',
    'https://example.test/a—__init__.py',
    'https://example.test/a–*b*/c',
  ])
    assert.deepEqual(parse(text), [{ insert: text }]);
});
