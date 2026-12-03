import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CATALOG,
  defaultConfig,
  discoverButtons,
  isKeyHeld,
  mergeConfig,
  MORE_ACTIONS,
  planToolbar,
  QUICK_REACTIONS,
  resolveHoldKey,
  type ToolbarConfig,
} from './helpers.ts';

const actions = [{ id: 'add_reaction' }, { id: 'comment' }, { id: 'share_message' }, { id: 'open_in_a_child_window' }];
const withModes = (modes: Record<string, 'always' | 'hold' | 'hidden'>): ToolbarConfig => ({
  buttons: defaultConfig().buttons.map((button) => ({ ...button, mode: modes[button.id] ?? button.mode })),
});

test('resolveHoldKey accepts valid modifiers and defaults to shift', () => {
  for (const key of ['shift', 'alt', 'control', 'meta']) assert.equal(resolveHoldKey(key), key);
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

test('the default toolbar renders nothing until revealed, then everything in Slack order', () => {
  assert.equal(planToolbar(defaultConfig(), actions, false).empty, true);
  const shown = planToolbar(defaultConfig(), actions, true);
  assert.deepEqual(
    shown.actions?.map((action) => action.id),
    actions.map((action) => action.id),
  );
  assert.equal(shown.quickReactions, true);
  assert.equal(shown.more, true);
});

test('always buttons show unrevealed and hidden buttons never show', () => {
  const config = withModes({ comment: 'always', [MORE_ACTIONS]: 'always', share_message: 'hidden' });
  const idle = planToolbar(config, actions, false);
  assert.equal(idle.empty, false);
  assert.deepEqual(
    idle.actions?.map((action) => action.id),
    ['comment'],
  );
  assert.equal(idle.quickReactions, false);
  assert.equal(idle.more, true);
  assert.ok(!planToolbar(config, actions, true).actions?.some((action) => action.id === 'share_message'));
});

test('saved order wins over Slack order and unknown actions keep their place at the end', () => {
  const config = mergeConfig({
    buttons: [
      { id: 'share_message', mode: 'hold' },
      { id: 'add_reaction', mode: 'hold' },
    ],
  });
  assert.deepEqual(
    planToolbar(config, actions, true).actions?.map((action) => action.id),
    ['share_message', 'add_reaction', 'comment', 'open_in_a_child_window'],
  );
});

test('mergeConfig drops junk, keeps named discoveries and fills in the catalog', () => {
  const merged = mergeConfig({
    buttons: [
      { id: 'comment', mode: 'always' },
      { id: 'comment', mode: 'hidden' },
      { id: 'mystery' },
      { id: 'send_to_slackbot', mode: 'bogus', name: 'Ask Slackbot' },
      null,
    ],
  });
  assert.deepEqual(merged.buttons.slice(0, 2), [
    { id: 'comment', mode: 'always' },
    { id: 'send_to_slackbot', mode: 'hold', name: 'Ask Slackbot' },
  ]);
  assert.equal(merged.buttons.length, CATALOG.length + 1);
  assert.deepEqual(mergeConfig('nonsense'), defaultConfig());
});

test('discoverButtons adds new actions before More actions and ignores ones without a button', () => {
  const config = defaultConfig();
  assert.equal(discoverButtons(config, actions), config);
  const next = discoverButtons(config, [...actions, { id: 'send_to_slackbot', name: 'Ask Slackbot…' }]);
  const ids = next.buttons.map((button) => button.id);
  assert.equal(ids.at(-1), MORE_ACTIONS);
  assert.equal(ids.at(-2), 'send_to_slackbot');
  assert.equal(next.buttons.at(-2)?.name, 'Ask Slackbot');
  assert.equal(ids[0], QUICK_REACTIONS);
});
