import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyAsMarkdown } from './copy.ts';

const clipboard = (seed: Record<string, string>) => {
  const data = { ...seed };
  return {
    data,
    getData: (type: string) => data[type] ?? '',
    setData: (type: string, value: string) => void (data[type] = value),
  };
};

test("puts Slack's Markdown on the plain clipboard and leaves the rich formats alone", () => {
  const copy = clipboard({
    'text/plain': 'bold link',
    'text/html': '<b>bold</b>',
    'text/markdown': '**bold** [link](u)',
  });
  assert.equal(copyAsMarkdown(copy), true);
  assert.deepEqual(copy.data, {
    'text/plain': '**bold** [link](u)',
    'text/html': '<b>bold</b>',
    'text/markdown': '**bold** [link](u)',
  });
});

test('leaves a copy without Markdown as it was', () => {
  const copy = clipboard({ 'text/plain': 'typed' });
  assert.equal(copyAsMarkdown(copy), false);
  assert.deepEqual(copy.data, { 'text/plain': 'typed' });
  assert.equal(copyAsMarkdown(null), false);
});
