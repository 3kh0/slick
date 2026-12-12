import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buttonKeys, pinnedButtons } from '../meta.ts';

it('keeps compact toolbar defaults for existing settings and respects individual overrides', () => {
  assert.deepEqual(pinnedButtons({}), ['pinMic', 'pinCamera', 'pinShare', 'pinCaptions']);
  assert.deepEqual(pinnedButtons({ pinMic: false, pinHand: true }), [
    'pinCamera',
    'pinShare',
    'pinCaptions',
    'pinHand',
  ]);
});

it('allows every configurable button on the toolbar or under More', () => {
  for (const visible of [true, false]) {
    const choices = Object.fromEntries(buttonKeys.map((key) => [key, visible]));
    assert.deepEqual(pinnedButtons(choices), visible ? buttonKeys : []);
  }
});
