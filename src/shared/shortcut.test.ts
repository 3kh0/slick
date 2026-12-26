import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comboFromEvent, formatCombo, isCombo } from './shortcut.ts';

const key = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({
  key: '',
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

test('shortcuts come from physical keys in a fixed modifier order', () => {
  assert.equal(comboFromEvent(key('Digit1', { metaKey: true, shiftKey: true, ctrlKey: true })), 'Ctrl+Shift+Meta+1');
  assert.equal(comboFromEvent(key('KeyA', { altKey: true })), 'Alt+A');
  assert.equal(comboFromEvent(key('BracketRight', { ctrlKey: true, shiftKey: true })), 'Ctrl+Shift+]');
  assert.equal(comboFromEvent(key('F5', { metaKey: true })), 'Meta+F5');
});

test('typing, Shift alone and bare modifiers never make a shortcut', () => {
  assert.equal(comboFromEvent(key('KeyA')), null);
  assert.equal(comboFromEvent(key('KeyA', { shiftKey: true })), null);
  assert.equal(comboFromEvent({ ...key('ControlLeft', { ctrlKey: true }), key: 'Control' }), null);
  assert.equal(comboFromEvent(key('Space', { ctrlKey: true })), null);
});

test('stored shortcuts are validated and shown per platform', () => {
  assert.ok(isCombo('Ctrl+Shift+1'));
  assert.ok(isCombo('Meta+]'));
  assert.ok(!isCombo('Shift+1'));
  assert.ok(!isCombo('Ctrl+'));
  assert.ok(!isCombo('Ctrl+Space'));
  assert.ok(!isCombo(42));
  assert.equal(formatCombo('Ctrl+Shift+Meta+1', true), '⌃⇧⌘1');
  assert.equal(formatCombo('Ctrl+Alt+K', false), 'Ctrl+Alt+K');
  assert.equal(formatCombo('Meta+K', false), 'Win+K');
});
