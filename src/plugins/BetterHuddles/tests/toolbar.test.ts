import assert from 'node:assert/strict';
import { it } from 'node:test';
import { fitToolbar, settings, buttonKeys, pinnedButtons, visibleButtons, cardButtons } from '../meta.ts';

it('defaults to six full huddle controls and keeps the three mini card controls', () => {
  const defaults = ['pinMic', 'pinCamera', 'pinShare', 'pinCaptions', 'pinReact', 'pinHand'];
  assert.deepEqual(visibleButtons({}), defaults);
  assert.deepEqual(pinnedButtons({}), defaults);
  assert.deepEqual(cardButtons(settings.cardButtons.default), ['pinMic', 'pinCamera', 'pinShare']);
});

it('preserves explicit toolbar pins and unpins', () => {
  assert.deepEqual(visibleButtons({ pinMic: false, pinReact: false, pinHand: false, pinStickers: true }), [
    'pinCamera',
    'pinShare',
    'pinCaptions',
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

it('overflows the last pins before wrapping More and Leave', () => {
  const pins = visibleButtons({});
  assert.deepEqual(fitToolbar(pins, 532, false), pins);
  assert.deepEqual(fitToolbar(pins, 531, false), pins.slice(0, 5));
  assert.deepEqual(fitToolbar(pins, 478, false), pins.slice(0, 5));
  assert.deepEqual(fitToolbar(pins, 358, true), pins);
  assert.deepEqual(fitToolbar(pins, 357, true), pins.slice(0, 5));
  assert.deepEqual(fitToolbar(buttonKeys, 358, true), pins);
  assert.deepEqual(fitToolbar(pins, 250, true), pins.slice(0, 3));
  assert.deepEqual(fitToolbar(buttonKeys, Infinity, false), buttonKeys);
});
