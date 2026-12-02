import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aussieBlocks, aussieName } from './emoji.ts';

const has = (names: string[]) => (name: string) => names.includes(name);

test('picks the first Australian emoji the workspace has', () => {
  assert.equal(aussieName('yay', has(['yay_aussie', 'australian-yay'])), 'australian-yay');
  assert.equal(aussieName('yay', has(['yay_australian', 'australian_yay'])), 'yay_australian');
  assert.equal(aussieName('wave', has([])), 'wave');
  assert.equal(aussieName('yay_aussie', has(['yay_aussie_australian'])), 'yay_aussie');
});

test('swaps emoji inside rich text and returns the same array when nothing changes', () => {
  const blocks = [
    {
      type: 'rich_text',
      elements: [{ type: 'rich_text_section', elements: [{ type: 'emoji', name: 'yay', unicode: '1f389' }] }],
    },
  ];
  const out = aussieBlocks(blocks, has(['yay_australian']));
  assert.deepEqual(out[0].elements[0].elements[0], { type: 'emoji', name: 'yay_australian' });
  assert.equal(blocks[0].elements[0].elements[0].name, 'yay');
  assert.equal(aussieBlocks(blocks, has([])), blocks);
});
