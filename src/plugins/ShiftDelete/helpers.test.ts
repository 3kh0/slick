import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  capturedKey,
  isDeleteAction,
  isModifierHeld,
  isOwnMessage,
  isTriggerHeld,
  keyLabel,
  normalizeKey,
  resolveBinding,
  rollupTimestamps,
} from './helpers.ts';

const held = (key: string | null) => ({
  shiftKey: key === 'shift',
  altKey: key === 'alt',
  ctrlKey: key === 'control',
  metaKey: key === 'meta',
});

test('resolves modifier and arbitrary key bindings with Shift as the default', () => {
  assert.equal(resolveBinding('alt'), 'alt');
  assert.equal(resolveBinding('control'), 'control');
  assert.equal(resolveBinding('meta'), 'meta');
  assert.equal(resolveBinding('shift'), 'shift');
  assert.equal(resolveBinding('Shift'), 'shift');
  assert.equal(resolveBinding('4'), '4');
  assert.equal(resolveBinding('A'), 'a');
  assert.equal(resolveBinding(' '), 'Space');
  assert.equal(resolveBinding(undefined), 'shift');
  assert.equal(resolveBinding(''), 'shift');
});

test('normalizes keys and captures canonical bindings from keyboard events', () => {
  assert.equal(normalizeKey('A'), 'a');
  assert.equal(normalizeKey(' '), 'Space');
  assert.equal(normalizeKey('Shift'), 'shift');
  assert.equal(normalizeKey(''), '');
  assert.equal(capturedKey({ key: '4', code: 'Digit4' }), '4');
  assert.equal(capturedKey({ key: '!', code: 'Digit1' }), '1');
  assert.equal(capturedKey({ key: 'A', code: 'KeyA' }), 'a');
  assert.equal(capturedKey({ key: 'Shift', code: 'ShiftLeft' }), 'shift');
  assert.equal(capturedKey({ key: ' ', code: 'Space' }), 'Space');
  assert.equal(capturedKey({ key: 'F2', code: 'F2' }), 'F2');
  assert.equal(capturedKey({ key: 'ArrowUp', code: 'ArrowUp' }), 'ArrowUp');
  assert.equal(capturedKey({ key: 'Unidentified' }), null);
  assert.equal(capturedKey({ key: 'Dead', code: 'Unknown' }), null);
});

test('formats key labels for modifiers and arbitrary keys', () => {
  assert.equal(keyLabel('shift'), 'Shift');
  assert.equal(keyLabel('alt'), 'Alt / Option');
  assert.equal(keyLabel('control'), 'Ctrl');
  assert.equal(keyLabel('meta'), 'Cmd / Meta');
  assert.equal(keyLabel('4'), '4');
  assert.equal(keyLabel('a'), 'A');
  assert.equal(keyLabel('Space'), 'Space');
  assert.equal(keyLabel('ArrowUp'), '↑');
  assert.equal(keyLabel('F2'), 'F2');
});

test('checks modifiers on events and uses tracked state for arbitrary keys', () => {
  assert.equal(isModifierHeld(held('shift'), 'shift'), true);
  assert.equal(isModifierHeld(held('shift'), 'alt'), false);
  assert.equal(isModifierHeld(held('alt'), 'alt'), true);
  assert.equal(isModifierHeld(held('control'), 'control'), true);
  assert.equal(isModifierHeld(held('meta'), 'meta'), true);
  assert.equal(isModifierHeld(undefined, 'shift'), false);

  assert.equal(isTriggerHeld(held('shift'), 'shift', false), true);
  assert.equal(isTriggerHeld(held(null), 'shift', true), false);
  assert.equal(isTriggerHeld(held(null), '4', false), false);
  assert.equal(isTriggerHeld(held(null), '4', true), true);
  assert.equal(isTriggerHeld(held('shift'), '4', true), true);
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
