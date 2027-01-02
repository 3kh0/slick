import assert from 'node:assert/strict';
import test from 'node:test';
import { registeredShortcuts, registerShortcut, type ShortcutOverrides } from './shortcuts.ts';

const press = (code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>>) => ({
  key: code,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...held,
});

test('matches the defaults until the user changes or clears them', () => {
  let overrides: ShortcutOverrides = {};
  const next = registerShortcut(
    'ChatTabs',
    { id: 'next', title: 'Next tab', defaults: () => ['Ctrl+Tab', 'Alt+Shift+ArrowRight'] },
    () => overrides,
  );
  assert.equal(next.matches(press('Tab', { ctrlKey: true })), true);
  assert.equal(next.matches(press('Tab', { ctrlKey: true, shiftKey: true })), false);
  assert.equal(next.matches(press('ArrowRight', { altKey: true, shiftKey: true })), true);
  assert.equal(next.matches(press('Tab', {})), false);

  overrides = { 'ChatTabs/next': ['Ctrl+J'] };
  assert.equal(next.matches(press('KeyJ', { ctrlKey: true })), true);
  assert.equal(next.matches(press('Tab', { ctrlKey: true })), false);
  overrides = { 'ChatTabs/next': [] };
  assert.equal(next.matches(press('KeyJ', { ctrlKey: true })), false);

  next.remove();
  assert.deepEqual(registeredShortcuts.get(), []);
});
