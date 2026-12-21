import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comboFromEvent, formatCombo, isCombo } from '../../shared/shortcut.ts';
import { blockedBy, conflict, defaultRule, emptyRule, match, readRules, resolveKey } from './rules.ts';
import { reminderTime, slackTime } from './reminders.ts';

const reply = { channelId: 'C1', threadTs: '123.000001', channel: { name: 'help-web' } };
const mac = 'Alt+Meta+Enter';
const automatic = { ...emptyRule, copy: true };

test('only the first enabled match runs and shortcut sends never fall through to normal rules', () => {
  const specific = { ...defaultRule, where: 'C1', list: 'saved' as const };
  const rules = [automatic, specific, defaultRule];
  assert.equal(match(rules, reply, mac, true), specific);
  assert.equal(match(rules, reply, '', true), automatic);
  assert.equal(match(rules, reply, 'Ctrl+Alt+Enter', false), specific);
  assert.equal(match(rules, { channelId: 'C1' }, mac, true), undefined);
  assert.equal(match([{ ...specific, enabled: false }, defaultRule], reply, mac, true), defaultRule);
  assert.equal(blockedBy(rules, 2, defaultRule, true), -1);
  assert.equal(blockedBy([defaultRule, specific], 1, specific, true), 0);
  assert.equal(blockedBy([{ ...defaultRule, enabled: false }], 1, specific, true), -1);
});

test('channel patterns match channel names and DMs include group DMs', () => {
  const wildcard = { ...automatic, where: '#help-*' };
  const dm = { ...automatic, where: 'dm', kind: 'any' as const };
  const rules = [wildcard, dm];
  assert.equal(match(rules, reply, '', true), wildcard);
  assert.equal(match(rules, { ...reply, channel: { name: 'unhelp-web' } }, '', true), undefined);
  assert.equal(match(rules, { ...reply, channel: { ...reply.channel, is_mpim: true } }, '', true), dm);
  assert.equal(match(rules, { channelId: 'D1' }, '', true), dm);
  assert.equal(match([{ ...automatic, kind: 'top' }], reply, '', true), undefined);
  assert.equal(blockedBy(rules, 2, { ...automatic, where: '#help-web' }, true), 0);
  assert.equal(blockedBy(rules, 2, { ...automatic, where: 'C1' }, true, '#help-web'), 0);
  assert.equal(blockedBy(rules, 2, { ...automatic, where: 'C1' }, true, '#other'), -1);
});

test('only ReplyActions accepts Enter, and recorded Control and Command are literal', () => {
  const key = { code: 'Enter', key: 'Enter', ctrlKey: true, shiftKey: false, altKey: false, metaKey: true };
  assert.equal(comboFromEvent(key), null);
  assert.equal(comboFromEvent(key, true), 'Ctrl+Meta+Enter');
  assert.equal(comboFromEvent({ ...key, code: 'NumpadEnter' }, true), 'Ctrl+Meta+Enter');
  assert.equal(formatCombo('Ctrl+Meta+Enter', true), '⌃⌘Enter');
  assert.equal(resolveKey('Meta+Enter', false), 'Meta+Enter');
  assert.equal(isCombo('Alt+Enter'), false);
  assert.ok(isCombo('Alt+Enter', true));
  assert.ok(conflict('Shift+Meta+Enter', true));
  assert.ok(conflict('Ctrl+Enter', false));
  assert.equal(conflict('Ctrl+Enter', true), undefined);
});

test('editing shortcuts cannot be recorded or matched by a previously saved rule', () => {
  for (const [isMac, mod, shifted] of [
    [true, 'Meta', 'Shift+Meta'],
    [false, 'Ctrl', 'Ctrl+Shift'],
  ] as const) {
    const keys = ['A', 'C', 'V', 'X', 'Y', 'Z', 'B', 'I', 'U', 'K', 'F'].map((key) => mod + '+' + key);
    keys.push(shifted + '+V', shifted + '+Z');
    if (isMac) keys.push('Alt+Shift+Meta+V');
    for (const key of keys) {
      const rules = readRules(JSON.stringify([{ ...defaultRule, key }, automatic]));
      assert.ok(conflict(key, isMac), key);
      assert.equal(match(rules, reply, key, isMac), undefined, key);
      assert.deepEqual(match(rules, reply, '', isMac), automatic);
    }
  }
  assert.equal(conflict('Meta+J', true), undefined);
  assert.ok(conflict('Meta+J', true, 'v'));
  assert.equal(conflict('Ctrl+Meta+Enter', true), undefined);
});

test('a malformed setting never enables a broader send rule', () => {
  assert.deepEqual(readRules('oops'), []);
  assert.deepEqual(
    readRules(
      JSON.stringify([
        null,
        emptyRule,
        defaultRule,
        { ...automatic, where: '' },
        { ...automatic, key: 'Enter' },
        { ...automatic, reminder: 'text' },
        { ...automatic, list: 'saved', reminder: 'tomorrow' },
        { ...automatic, list: ['saved', 'todo'] },
        { ...defaultRule, kind: 'top' },
      ]),
    ),
    [defaultRule],
  );
});

test('old list choices load once, keeping To-dos and reminders when both were selected', () => {
  const old = { ...automatic, list: undefined, saved: true, todo: false };
  assert.deepEqual(readRules(JSON.stringify([old, { ...old, todo: true, reminder: '3h' }])), [
    { ...automatic, list: 'saved' },
    { ...automatic, list: 'todo', reminder: '3h' },
  ]);
});

const now = new Date(2026, 11, 21, 11, 45, 0);
const prefs = { reminder_notification_time: '10:30', dnd_enabled: true, dnd_end_hour: '11:00' };
const date = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime() / 1000;
test('preset and day-only reminders follow the Slack preference, including midnight', () => {
  assert.equal(reminderTime('tomorrow', '', prefs, now), date(22, 10, 30));
  assert.equal(reminderTime('monday', '', prefs, now), date(28, 10, 30));
  assert.equal(reminderTime('30m', '', prefs, now), date(21, 12, 15));
  assert.equal(reminderTime('text', 'I’ll look tomorrow', prefs, now), date(22, 10, 30));
  assert.equal(slackTime({ ...prefs, reminder_notification_time: '0:00' }), 0);
  assert.equal(slackTime({ ...prefs, reminder_notification_time: undefined }), 11 * 60);
});

test('message reminders require one clear future time', () => {
  const when = (text: string) => reminderTime('text', text, prefs, now);
  assert.equal(when('by Friday at 3pm'), date(25, 15));
  assert.equal(when('in an hour'), date(21, 12, 45));
  assert.equal(when('In 4 hours'), date(21, 15, 45));
  assert.equal(when('Tomorrow at 12:30 am'), date(22, 0, 30));
  assert.equal(when('at 17:15'), date(21, 17, 15));
  for (const text of [
    'soon',
    'Friday or tomorrow',
    'tomorrow at 5',
    'at 10am',
    'at 28:00',
    'tomorrow at 3pm or 4pm',
    'in 2 hours or tomorrow',
    'https://example.org/friday',
  ]) {
    assert.equal(when(text), undefined, text);
  }
});
