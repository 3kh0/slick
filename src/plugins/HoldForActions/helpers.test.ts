import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Action,
  defaultConfig,
  discoverButtons,
  isKeyHeld,
  keyLabel,
  mergeConfig,
  MORE_ACTIONS,
  placeButton,
  planToolbar,
  QUICK_REACTIONS,
  resetConfig,
  resolveHoldKey,
  type ToolbarConfig,
} from './helpers.ts';

const icon = (name: string) => ({ props: { name } });
const actions: Action[] = [
  { id: 'add_reaction', name: 'Add reaction…', icon: icon('add-reaction') },
  { id: 'comment', name: 'Reply in thread', icon: icon('threads') },
  { id: 'share_message', name: 'Forward message…', icon: icon('share-message') },
  { id: 'open_in_a_child_window', name: 'Open in new window', icon: icon('open-in-window') },
];
const ids = (config: ToolbarConfig) => config.buttons.map((button) => button.id);
const seeded = () => discoverButtons(defaultConfig(), actions);
const withModes = (modes: Record<string, 'always' | 'hold' | 'hidden'>): ToolbarConfig => ({
  buttons: seeded().buttons.map((button) => ({ ...button, mode: modes[button.id] ?? button.mode })),
});

test('resolveHoldKey accepts valid modifiers and defaults to shift', () => {
  for (const key of ['shift', 'alt', 'control', 'meta']) assert.equal(resolveHoldKey(key), key);
  assert.equal(resolveHoldKey('unknown'), 'shift');
  assert.equal(resolveHoldKey(undefined), 'shift');
});

test('isKeyHeld checks the matching modifier flag and keyLabel names it per platform', () => {
  const none = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  assert.equal(isKeyHeld({ ...none, shiftKey: true }, 'shift'), true);
  assert.equal(isKeyHeld({ ...none, shiftKey: true }, 'alt'), false);
  assert.equal(isKeyHeld({ ...none, altKey: true }, 'alt'), true);
  assert.equal(isKeyHeld({ ...none, ctrlKey: true }, 'control'), true);
  assert.equal(isKeyHeld({ ...none, metaKey: true }, 'meta'), true);
  assert.equal(keyLabel('alt', true), 'Option');
  assert.equal(keyLabel('alt', false), 'Alt');
  assert.equal(keyLabel('meta', true), 'Cmd');
});

test('the default config lists only what Slack always renders', () => {
  assert.deepEqual(ids(defaultConfig()), [QUICK_REACTIONS, MORE_ACTIONS]);
});

test('discoverButtons records name and icon in Slack order and skips actions without a button', () => {
  const config = seeded();
  assert.deepEqual(ids(config), [QUICK_REACTIONS, 'add_reaction', 'comment', 'share_message', MORE_ACTIONS]);
  assert.deepEqual(config.buttons[1], { id: 'add_reaction', mode: 'hold', name: 'Add reaction', icon: 'add-reaction' });
  assert.equal(discoverButtons(config, actions), config);
});

test('a plugin button first seen on a thread reply still lands after Reply in thread', () => {
  const reply = [actions[0], { id: 'slick_quote_message', name: 'Quote message', icon: 'quote' }, actions[2]];
  assert.deepEqual(ids(discoverButtons(seeded(), reply)), [
    QUICK_REACTIONS,
    'add_reaction',
    'comment',
    'slick_quote_message',
    'share_message',
    MORE_ACTIONS,
  ]);
});

test('discoverButtons places a new action after its known neighbour', () => {
  const thread = [actions[0], { id: 'jump', name: 'Open in channel', icon: icon('arrow-right') }, actions[2]];
  assert.deepEqual(ids(discoverButtons(seeded(), thread)), [
    QUICK_REACTIONS,
    'add_reaction',
    'jump',
    'comment',
    'share_message',
    MORE_ACTIONS,
  ]);
});

test('the default toolbar renders nothing until revealed, then everything in Slack order', () => {
  assert.equal(planToolbar(seeded(), actions, false).empty, true);
  const shown = planToolbar(seeded(), actions, true);
  assert.deepEqual(
    shown.actions?.map((action) => action.id),
    actions.map((action) => action.id),
  );
  assert.equal(shown.quickReactions && shown.more, true);
});

test('always buttons show unrevealed and hidden buttons never show', () => {
  const config = withModes({ comment: 'always', [MORE_ACTIONS]: 'always', share_message: 'hidden' });
  const idle = planToolbar(config, actions, false);
  assert.deepEqual(
    idle.actions?.map((action) => action.id),
    ['comment'],
  );
  assert.equal(idle.quickReactions, false);
  assert.equal(idle.more, true);
  assert.ok(!planToolbar(config, actions, true).actions?.some((action) => action.id === 'share_message'));
});

test('placeButton reorders within the shown row, skipping hidden and pinned buttons', () => {
  const config = withModes({ comment: 'hidden' });
  assert.deepEqual(ids(placeButton(config, 'share_message', 'hold', 0)), [
    QUICK_REACTIONS,
    'share_message',
    'add_reaction',
    'comment',
    MORE_ACTIONS,
  ]);
  const shown = placeButton(config, 'comment', 'hold', 2);
  assert.deepEqual(ids(shown), [QUICK_REACTIONS, 'add_reaction', 'share_message', 'comment', MORE_ACTIONS]);
  assert.equal(shown.buttons.find((button) => button.id === 'comment')?.mode, 'hold');
  assert.equal(placeButton(config, MORE_ACTIONS, 'always', 0).buttons.at(-1)?.mode, 'always');
  assert.deepEqual(ids(placeButton(config, 'add_reaction', 'hidden', 0)), ids(config));
});

test('planToolbar follows the saved order', () => {
  const config = placeButton(seeded(), 'share_message', 'hold', 0);
  assert.deepEqual(
    planToolbar(config, actions, true).actions?.map((action) => action.id),
    ['share_message', 'add_reaction', 'comment', 'open_in_a_child_window'],
  );
});

test('mergeConfig drops unnamed or duplicate entries and keeps the pinned buttons', () => {
  const merged = mergeConfig({
    buttons: [
      { id: 'comment', mode: 'always', name: 'Reply in thread', icon: 'threads' },
      { id: 'comment', mode: 'hidden', name: 'again' },
      { id: 'mystery' },
      { id: 'later', mode: 'bogus', name: 'Save for later' },
      null,
    ],
  });
  assert.deepEqual(merged.buttons, [
    { id: QUICK_REACTIONS, mode: 'hold' },
    { id: 'comment', mode: 'always', name: 'Reply in thread', icon: 'threads' },
    { id: 'later', mode: 'hold', name: 'Save for later' },
    { id: MORE_ACTIONS, mode: 'hold' },
  ]);
  assert.deepEqual(mergeConfig('nonsense'), defaultConfig());
});

test('resetConfig restores Slack order from recent toolbars and keeps buttons it has not seen lately', () => {
  let config = discoverButtons(seeded(), [{ id: 'jump', name: 'Open in channel' }]);
  config = placeButton(placeButton(config, 'share_message', 'always', 0), 'comment', 'hidden');
  const reset = resetConfig(config, [actions]);
  assert.deepEqual(ids(reset), [QUICK_REACTIONS, 'add_reaction', 'comment', 'share_message', 'jump', MORE_ACTIONS]);
  assert.ok(reset.buttons.every((button) => button.mode === 'hold'));
});
