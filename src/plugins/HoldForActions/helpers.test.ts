import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCss, HELD_CLASS, isKeyHeld, resolveHoldKey } from './helpers.ts';

test('resolveHoldKey accepts valid modifiers and defaults to shift', () => {
  assert.equal(resolveHoldKey('shift'), 'shift');
  assert.equal(resolveHoldKey('alt'), 'alt');
  assert.equal(resolveHoldKey('control'), 'control');
  assert.equal(resolveHoldKey('meta'), 'meta');
  assert.equal(resolveHoldKey('unknown'), 'shift');
  assert.equal(resolveHoldKey(undefined), 'shift');
});

test('isKeyHeld checks the matching modifier flag', () => {
  const none = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  assert.equal(isKeyHeld({ ...none, shiftKey: true }, 'shift'), true);
  assert.equal(isKeyHeld({ ...none, shiftKey: true }, 'alt'), false);
  assert.equal(isKeyHeld({ ...none, altKey: true }, 'alt'), true);
  assert.equal(isKeyHeld({ ...none, ctrlKey: true }, 'control'), true);
  assert.equal(isKeyHeld({ ...none, metaKey: true }, 'meta'), true);
});

test('buildCss keeps the toolbar visible while the key is held or overflow menu is open', () => {
  const globalCss = buildCss(false);
  assert.ok(globalCss.includes(`html:not(.${HELD_CLASS}):not(:has(.p-message_actions_menu))`));
  assert.ok(globalCss.includes(':not(:has([aria-expanded="true"]))'));
  assert.ok(!globalCss.includes('.p-threads_flexpane'));

  const threadCss = buildCss(true);
  assert.ok(threadCss.includes('.p-threads_flexpane'));
  assert.ok(threadCss.includes('.p-threads_view'));
});
