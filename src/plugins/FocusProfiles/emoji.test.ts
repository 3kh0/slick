import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEmojiIndex, normalizeEmoji, searchEmoji } from './emoji.ts';

test('buildEmojiIndex merges standard and custom emoji', () => {
  const index = buildEmojiIndex({
    emoji: { 'party-parrot': 'https://x', shipit: 'alias:squirrel' },
    categories: [{ name: 'people', emoji_names: ['smile', 'smiley'] }],
  });
  assert.deepEqual(index.names, ['party-parrot', 'shipit', 'smile', 'smiley']);
  assert.deepEqual(buildEmojiIndex(null).names, []);
});

test('buildEmojiIndex resolves custom aliases to their image', () => {
  const index = buildEmojiIndex({
    emoji: { parrot: 'https://e/parrot.gif', bird: 'alias:parrot', thumbs: 'alias:+1', loop: 'alias:loop' },
  });
  assert.equal(index.urls.get('bird'), 'https://e/parrot.gif');
  assert.equal(index.urls.has('thumbs'), false);
  assert.equal(index.urls.has('loop'), false);
});

test('searchEmoji puts prefix matches first and stops at the limit', () => {
  const index = buildEmojiIndex({ emoji: { smile: '', 'big-smile': '', smiley: '', frown: '' } });
  assert.deepEqual(searchEmoji(index, ':smi'), ['smile', 'smiley', 'big-smile']);
  assert.deepEqual(searchEmoji(index, 'smi', 1), ['smile']);
  assert.deepEqual(searchEmoji(index, 'zzz'), []);
});

test('searchEmoji stays fast with 50,000 custom emoji', () => {
  const emoji: Record<string, string> = {};
  for (let i = 0; i < 50_000; i++) emoji[`custom-${i}`] = '';
  const index = buildEmojiIndex({ emoji });
  const started = performance.now();
  for (let i = 0; i < 20; i++) searchEmoji(index, `${i}99`);
  assert.ok(performance.now() - started < 500);
  assert.equal(searchEmoji(index, 'custom-4999').length, 11);
});

test('normalizeEmoji accepts names with or without colons', () => {
  assert.equal(normalizeEmoji('smile'), ':smile:');
  assert.equal(normalizeEmoji(' :Smile: '), ':smile:');
  assert.equal(normalizeEmoji(':wave::skin-tone-3:'), ':wave::skin-tone-3:');
  assert.equal(normalizeEmoji(''), '');
});
