import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actionLabel,
  activityKey,
  activityMenuEntries,
  coerceCatalog,
  emptyCatalog,
  findTemplateItem,
  hoverEntries,
  isActivityTemplate,
  mergeEntries,
  messageMenuEntries,
  normalizeEmoji,
  parseAction,
} from './actions.ts';

test('parseAction reads every key shape', () => {
  assert.deepEqual(parseAction(''), { kind: 'none' });
  assert.deepEqual(parseAction('nonsense'), { kind: 'none' });
  assert.deepEqual(parseAction('msg:comment'), { kind: 'message', id: 'comment' });
  assert.deepEqual(parseAction('app:A123:456'), { kind: 'app', appId: 'A123', id: '456' });
  assert.deepEqual(parseAction('app:A123'), { kind: 'none' });
  assert.deepEqual(parseAction('react::+1:'), { kind: 'react', emoji: '+1' });
  assert.deepEqual(parseAction('react:not an emoji'), { kind: 'none' });
  assert.deepEqual(parseAction('act:read'), { kind: 'activity', key: 'act:read' });
  assert.deepEqual(parseAction('actlabel:Add to-do'), { kind: 'activity', key: 'actlabel:Add to-do' });
  assert.deepEqual(parseAction('hover:eraser'), { kind: 'hover', icon: 'eraser' });
  assert.deepEqual(parseAction('hover:"]'), { kind: 'none' });
});

test('normalizeEmoji keeps names and skin tones', () => {
  assert.equal(normalizeEmoji(' :white_check_mark: '), 'white_check_mark');
  assert.equal(normalizeEmoji('wave::skin-tone-3'), 'wave::skin-tone-3');
  assert.equal(normalizeEmoji('<script>'), '');
});

test('messageMenuEntries flattens submenus and keys app shortcuts by app', () => {
  const entries = messageMenuEntries([
    [{ id: 'comment', name: 'Reply in thread', icon: {} }],
    [],
    [
      {
        id: 'organize_actions_menu',
        name: 'Organise',
        submenuActions: [{ id: 'pin', name: 'Pin to channel' }],
      },
      {
        id: 'connect_to_apps_actions_menu',
        name: 'Connect to apps',
        submenuActions: [
          { id: '98', appId: 'A1', name: 'Inspect', description: 'Dev Tools' },
          { id: 'browse_apps', name: 'More message shortcuts…' },
        ],
      },
    ],
  ]);
  assert.deepEqual(entries, [
    { key: 'msg:comment', name: 'Reply in thread' },
    { key: 'msg:pin', name: 'Organise › Pin to channel' },
    { key: 'app:A1:98', name: 'Inspect (Dev Tools)' },
  ]);
});

const click = () => {};
const activityTemplate = [
  {
    label: 'Mark as unread',
    click,
    className: 'p-activity_item_context_menu__item',
    autoClogProps: { elementName: 'activity_mark_as_unread' },
  },
  { label: 'Add to-do', click, className: 'p-activity_item_context_menu__item' },
  { type: 'separator' },
  {
    label: 'Remind me about this',
    type: 'submenu',
    submenu: [{ label: 'In 1 hour', click, autoClogProps: { elementName: 'activity_remind_me_one_hour' } }],
  },
  { label: 'Open in split view', click, className: 'p-activity_item_context_menu__item' },
];

test('activity menus are recognised and keyed', () => {
  assert.equal(isActivityTemplate(activityTemplate), true);
  assert.equal(isActivityTemplate([{ label: 'Copy name', click }]), false);
  assert.deepEqual(activityMenuEntries(activityTemplate), [
    { key: 'act:read', name: 'Mark as read / unread' },
    { key: 'act:todo', name: 'Add / remove to-do' },
    { key: 'act:activity_remind_me_one_hour', name: 'Remind me about this › In 1 hour' },
    { key: 'act:split', name: 'Open in split view' },
  ]);
});

test('toggle keys match either state of the item', () => {
  assert.equal(
    activityKey({ label: 'Mark as read', autoClogProps: { elementName: 'activity_mark_as_read' } }),
    'act:read',
  );
  assert.equal(findTemplateItem(activityTemplate, 'act:read')?.label, 'Mark as unread');
  assert.equal(findTemplateItem(activityTemplate, 'act:activity_remind_me_one_hour')?.label, 'In 1 hour');
  assert.equal(findTemplateItem(activityTemplate, 'act:follow'), undefined);
});

test('to-do and Later are separate actions when a menu offers both', () => {
  const both = [
    { label: 'Save for later', click },
    { label: 'Add to-do', click },
  ];
  assert.equal(findTemplateItem(both, 'act:todo')?.label, 'Add to-do');
  assert.equal(findTemplateItem(both, 'act:later')?.label, 'Save for later');
});

test('mergeEntries only grows, and returns the same catalog when nothing is new', () => {
  const catalog = emptyCatalog();
  assert.equal(mergeEntries(catalog, 'message', [{ key: 'msg:comment', name: 'Seeded already' }]), catalog);
  const next = mergeEntries(catalog, 'message', [{ key: 'msg:view_stats', name: 'View message activity…' }]);
  assert.notEqual(next, catalog);
  assert.deepEqual(next.message, [{ key: 'msg:view_stats', name: 'View message activity…' }]);
  assert.equal(mergeEntries(next, 'message', [{ key: 'msg:view_stats', name: 'Again' }]), next);
});

test('coerceCatalog drops malformed and duplicate entries', () => {
  assert.deepEqual(
    coerceCatalog({
      message: [{ key: 'msg:a', name: 'A' }, { key: 'msg:a', name: 'dupe' }, { key: 1, name: 'x' }, null],
      activity: 'nope',
    }),
    { message: [{ key: 'msg:a', name: 'A' }], activity: [] },
  );
});

test('hoverEntries keeps toolbar buttons the menu does not already cover', () => {
  assert.deepEqual(
    hoverEntries([
      { icon: 'mark-as-unread', label: 'Mark as unread' },
      { icon: 'eraser', label: 'Clear' },
      { icon: 'ai-sparkle', label: 'Catch up' },
      { icon: 'ellipsis-vertical-filled', label: 'More actions' },
      { icon: '', label: 'No icon' },
    ]),
    [
      { key: 'hover:eraser', name: 'Clear' },
      { key: 'hover:ai-sparkle', name: 'Catch up' },
    ],
  );
});

test('actionLabel prefers the short name, then the menu name without its parent', () => {
  const catalog = { message: [{ key: 'msg:view_stats', name: 'More › View message activity…' }], activity: [] };
  assert.equal(actionLabel('msg:comment', catalog), 'Reply');
  assert.equal(actionLabel('msg:view_stats', catalog), 'View message activity');
  assert.equal(actionLabel('react:eyes', catalog), ':eyes:');
});
