import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeleteAction, isModifierHeld, isOwnMessage, resolveModifier, rollupTimestamps } from './helpers.ts';

const held = (key: string) => ({
  shiftKey: key === 'shift',
  altKey: key === 'alt',
  ctrlKey: key === 'control',
  metaKey: key === 'meta',
});

test('resolves the configured modifier with Shift as the default', () => {
  assert.equal(resolveModifier('alt'), 'alt');
  assert.equal(resolveModifier('control'), 'control');
  assert.equal(resolveModifier('meta'), 'meta');
  assert.equal(resolveModifier('shift'), 'shift');
  assert.equal(resolveModifier(undefined), 'shift');
  assert.equal(resolveModifier('bogus'), 'shift');
});

test('checks the held modifier on keyboard and pointer events', () => {
  assert.equal(isModifierHeld(held('shift'), 'shift'), true);
  assert.equal(isModifierHeld(held('shift'), 'alt'), false);
  assert.equal(isModifierHeld(held('alt'), 'alt'), true);
  assert.equal(isModifierHeld(held('control'), 'control'), true);
  assert.equal(isModifierHeld(held('meta'), 'meta'), true);
  assert.equal(isModifierHeld(undefined, 'shift'), false);
});

test('recognises delete actions by id or data-qa', () => {
  assert.equal(isDeleteAction({ id: 'delete_message' }), true);
  assert.equal(isDeleteAction({ 'data-qa': 'delete_message' }), true);
  assert.equal(isDeleteAction({ id: 'edit_message' }), false);
  assert.equal(isDeleteAction(undefined), false);
});

test('collects and sorts truthy rollup timestamps', () => {
  assert.deepEqual(rollupTimestamps(undefined), []);
  assert.deepEqual(rollupTimestamps({}), []);
  assert.deepEqual(
    rollupTimestamps({
      first: { timestamps: ['3', '1'] },
      second: { timestamps: ['2', '', 'bad'] },
      empty: {},
      broken: { timestamps: 'nope' },
    }),
    ['1', '2', '3', 'bad'],
  );
});

test('treats a message as yours only when its author matches', () => {
  assert.equal(isOwnMessage({ user: 'U1' }, 'U1'), true);
  assert.equal(isOwnMessage({ user: 'U2' }, 'U1'), false);
  assert.equal(isOwnMessage({}, 'U1'), false);
  assert.equal(isOwnMessage(undefined, 'U1'), false);
  assert.equal(isOwnMessage({ user: 'U1' }, undefined), false);
  assert.equal(isOwnMessage({ user: 'U1' }, ''), false);
});
