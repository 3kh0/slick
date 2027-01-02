import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionName, type MenuAction, menuActions, mergeActions, pluginActions, someoneElse } from './actions.ts';

// The shape of Slack's menu, with labels in another language.
const menu = (...extra: MenuAction[]): MenuAction[] => [
  { label: 'Profil anzeigen' },
  { key: 'message', label: 'Nachricht' },
  { type: 'divider' },
  { label: 'VIP', autoClogProps: { label: 'add_priority_user' } },
  { label: 'Kontakt teilen' },
  { type: 'divider' },
  { label: 'Namen kopieren' },
  { key: 'copy_display_name', label: 'Anzeigenamen kopieren' },
  { label: 'Link kopieren' },
  ...extra,
];

test('Slack’s menu items are found in any language', () => {
  const found = menuActions(menu());
  assert.deepEqual(
    [...found].map(([id, item]) => `${id} ${item.label}`),
    [
      'menu:profile Profil anzeigen',
      'menu:message Nachricht',
      'menu:vip VIP',
      'menu:share Kontakt teilen',
      'menu:copy_name Namen kopieren',
      'menu:copy_display_name Anzeigenamen kopieren',
      'menu:copy_link Link kopieren',
    ],
  );
});

test('copy name and link are found for deactivated members, who have no display name item', () => {
  const found = menuActions([
    { label: 'Profil anzeigen' },
    { type: 'separator' },
    { key: 'message', label: 'Nachricht' },
    { type: 'separator' },
    { label: 'Namen kopieren' },
    { label: 'Link kopieren' },
    { type: 'separator', key: 'plugin-separator' },
    { key: 'nickname', label: 'Set nickname…' },
  ]);
  assert.deepEqual(
    [...found.keys()],
    ['menu:profile', 'menu:message', 'menu:copy_name', 'menu:copy_link', 'menu:nickname'],
  );
  assert.equal(found.get('menu:copy_link')?.label, 'Link kopieren');
});

test('what plugins add is listed apart from Slack’s own', () => {
  const extra: MenuAction[] = [
    { type: 'divider' },
    { key: 'focus', label: 'Add to focus profile', type: 'submenu', template: [] },
    { key: 'hidden', label: 'Hidden', show: false },
    { label: 'No key' },
    { key: 'drawn', label: {} },
  ];
  assert.deepEqual(pluginActions(menu(...extra)), [
    { id: 'menu:focus', name: 'Add to focus profile' },
    { id: 'menu:label:No key', name: 'No key' },
  ]);
});

test('a menu that is not a list has no actions', () => {
  for (const template of [undefined, null, 'x', {}]) assert.equal(menuActions(template).size, 0);
  assert.equal(menuActions([null, undefined]).size, 0);
});

test('merging keeps the same list when nothing is new', () => {
  const before = [{ id: 'menu:a', name: 'A' }];
  assert.equal(mergeActions(before, [{ id: 'menu:a', name: 'Again' }]), before);
  assert.deepEqual(mergeActions(before, [{ id: 'menu:b', name: 'B' }]), [...before, { id: 'menu:b', name: 'B' }]);
});

test('buttons are named after what they do', () => {
  assert.equal(actionName('copy', ' {id} ', []), 'Copy ID');
  assert.equal(actionName('copy', '{display}', []), 'Copy');
  assert.equal(actionName('link', '', []), 'Open link');
  assert.equal(actionName('menu:message', '', []), 'Message them');
  assert.equal(actionName('menu:x', '', [{ id: 'menu:x', name: 'Nickname…' }]), 'Nickname');
  assert.equal(actionName('menu:gone', '', []), 'Run');
});

test('saved buttons use the current menu even before the editor discovers plugins', () => {
  const actions = menuActions(menu({ key: 'nickname', label: 'Set nickname…' }));
  assert.equal(actionName('menu:nickname', '', actions.get('menu:nickname')), 'Set nickname');
  assert.equal(actionName('menu:profile', '', actions.get('menu:profile')), 'Profil anzeigen');
  assert.equal(actionName('menu:message', '', { label: {} }), 'Message them');
});

test('plugin actions are looked up on a real person who is not you', () => {
  const members = [
    undefined,
    { id: 'USLACKBOT' },
    { id: 'U1' },
    { id: 'U2', is_bot: true },
    { id: 'U3', deleted: true },
    { id: 'U4' },
  ];
  assert.equal(someoneElse(members, 'U1'), 'U4');
  assert.equal(someoneElse([{ id: 'U1' }], 'U1'), undefined);
});
