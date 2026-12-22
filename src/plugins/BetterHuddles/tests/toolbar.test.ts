import assert from 'node:assert/strict';
import { it } from 'node:test';
import { settings, buttonKeys, pinnedButtons, visibleButtons, cardButtons } from '../meta.ts';

it('keeps compact toolbar defaults for existing settings and respects individual overrides', () => {
  assert.deepEqual(pinnedButtons({}), ['pinMic', 'pinCamera', 'pinShare', 'pinCaptions', 'pinStickers']);
  assert.deepEqual(pinnedButtons({ pinMic: false, pinHand: true }), [
    'pinCamera',
    'pinShare',
    'pinCaptions',
    'pinHand',
    'pinStickers',
  ]);
});

it('allows every configurable button on the toolbar or under More', () => {
  for (const visible of [true, false]) {
    const choices = Object.fromEntries(buttonKeys.map((key) => [key, visible]));
    assert.deepEqual(pinnedButtons(choices), visible ? buttonKeys : []);
  }
});
it('adds stickers to the expanded toolbar', () => {
  const old = visibleButtons({ compactControls: false, pinMic: false });
  assert.equal(old.length, 9);
  assert.ok(old.includes('pinStickers'));
  assert.ok(old.includes('pinMic'));
  assert.ok(!old.includes('pinChannel'));
});
it('keeps meeting notes opt-in and theme selection pinnable', () => {
  assert.equal(settings.sidebarNotes.default, false);
  assert.equal(
    settings.sidebarChat.default && settings.sidebarPeople.default && settings.sidebarCaptions.default,
    true,
  );
  assert.ok(pinnedButtons({ pinTheme: true }).includes('pinTheme'));
});
it('bounds card pins, ignores duplicates and unknowns and allows an empty card', () => {
  assert.deepEqual(cardButtons('pinHand,pinMic,unknown,pinHand,pinShare,pinCamera'), ['pinHand', 'pinMic', 'pinShare']);
  assert.deepEqual(cardButtons(''), []);
});
