import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applySchedule,
  classify,
  coerceSidebarPages,
  coerceState,
  newProfile,
  nextProfileName,
  pageForRow,
  pageLabel,
  pageForView,
  NO_SECTIONS,
  notificationChannel,
  personLevel,
  resolveLevel,
  toggleRule,
  type Profile,
} from './rules.ts';

const none = NO_SECTIONS;
const profile = (patch: Partial<Profile> = {}): Profile => ({ ...newProfile(), id: 'work', ...patch });

test('allow mode hides everything that is not listed', () => {
  const work = profile({ rules: [{ kind: 'channel', id: 'C1', label: '#eng', level: 'notify' }] });
  assert.equal(resolveLevel(work, classify('C1', {}), none), 'notify');
  assert.equal(resolveLevel(work, classify('C2', {}), none), 'hide');
  assert.equal(resolveLevel(work, classify('D1', { is_im: true, user: 'U1' }), none), 'hide');
});

test('hide mode shows everything that is not listed', () => {
  const evening = profile({ mode: 'hide', rules: [{ kind: 'channel', id: 'C1', label: '#eng', level: 'hide' }] });
  assert.equal(resolveLevel(evening, classify('C1', {}), none), 'hide');
  assert.equal(resolveLevel(evening, classify('C2', {}), none), 'notify');
});

test('a person rule beats the all-DMs switch', () => {
  const work = profile({
    allDms: 'notify',
    rules: [{ kind: 'person', id: 'U2', label: 'Sam', level: 'hide' }],
  });
  assert.equal(resolveLevel(work, classify('D1', { is_im: true, user: 'U1' }), none), 'notify');
  assert.equal(resolveLevel(work, classify('D2', { is_im: true, user: 'U2' }), none), 'hide');
  assert.equal(personLevel(work, 'U2'), 'hide');
  assert.equal(personLevel(work, 'U1'), 'notify');
});

test('group DMs follow their own rule, then the all-group-DMs switch', () => {
  const work = profile({ allMpims: 'quiet', rules: [{ kind: 'mpim', id: 'G1', label: 'a, b', level: 'notify' }] });
  assert.equal(resolveLevel(work, classify('G1', { is_mpim: true }), none), 'notify');
  assert.equal(resolveLevel(work, classify('G2', { is_mpim: true }), none), 'quiet');
  // The all-DMs switch doesn't cover group DMs.
  assert.equal(resolveLevel(profile({ allDms: 'notify' }), classify('G2', { is_mpim: true }), none), 'hide');
});

test('a section rule covers its channels unless a channel has its own rule', () => {
  const sections = {
    members: new Map([
      ['C1', ['S1']],
      ['C2', ['S1']],
    ]),
  };
  const work = profile({
    rules: [
      { kind: 'section', id: 'S1', label: 'Team', level: 'quiet' },
      { kind: 'channel', id: 'C2', label: '#loud', level: 'hide' },
    ],
  });
  assert.equal(resolveLevel(work, classify('C1', {}), sections), 'quiet');
  assert.equal(resolveLevel(work, classify('C2', {}), sections), 'hide');
  assert.equal(resolveLevel(work, classify('C3', {}), sections), 'hide');
});

test('toggleRule adds at the mode default and removes again', () => {
  const allow = toggleRule(profile(), { kind: 'channel', id: 'C1', label: '#eng' });
  assert.equal(allow.rules[0].level, 'notify');
  assert.equal(toggleRule(allow, { kind: 'channel', id: 'C1', label: '#eng' }).rules.length, 0);
  assert.equal(
    toggleRule(profile({ mode: 'hide' }), { kind: 'person', id: 'U1', label: 'Sam' }).rules[0].level,
    'hide',
  );
});

test('coerceState drops broken profiles, duplicate rules and unknown active ids', () => {
  const state = coerceState({
    profiles: [
      {
        id: 'a',
        name: 'A',
        mode: 'hide',
        emoji: 'not an emoji',
        rules: [
          { kind: 'channel', id: 'C1', level: 'quiet' },
          { kind: 'channel', id: 'C1', level: 'hide' },
          { kind: 'person', id: 'C1' },
          { kind: 'wat', id: 'C2' },
        ],
        schedule: [
          { days: [1, 1, 9], start: '09:00', end: '17:00' },
          { days: [1], start: '9am', end: '5pm' },
        ],
      },
      { name: 'no id' },
      { id: 'a' },
    ],
    active: 'missing',
    scheduled: 'a',
  });
  assert.equal(state.profiles.length, 1);
  const [a] = state.profiles;
  assert.equal(a.emoji, ':dart:');
  assert.deepEqual(a.rules, [{ kind: 'channel', id: 'C1', label: 'C1', level: 'quiet' }]);
  assert.deepEqual(a.schedule, [{ days: [1], start: '09:00', end: '17:00' }]);
  assert.equal(state.active, null);
  assert.equal(state.scheduled, 'a');
  assert.deepEqual(coerceState(null), { profiles: [], active: null, scheduled: null });
});

test('notificationChannel finds the conversation in the shapes Slack uses', () => {
  assert.equal(notificationChannel({ message: { channel: 'C1' } }), 'C1');
  assert.equal(notificationChannel({ channelId: 'D2' }), 'D2');
  assert.equal(notificationChannel({ channel: { id: 'G3' } }), 'G3');
  assert.equal(notificationChannel({ title: 'hi' }), undefined);
  assert.equal(notificationChannel(undefined), undefined);
});

test('applySchedule switches at window edges and leaves manual picks alone', () => {
  const work = profile({ schedule: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }] });
  const monday = (hours: number) => new Date(2026, 11, 14, hours);
  let state = { profiles: [work], active: null as string | null, scheduled: null as string | null };
  state = applySchedule(state, monday(10));
  assert.deepEqual([state.active, state.scheduled], ['work', 'work']);
  // Turned off by hand mid-window: stays off.
  state = applySchedule({ ...state, active: null }, monday(11));
  assert.equal(state.active, null);
  state = applySchedule(state, monday(18));
  assert.deepEqual([state.active, state.scheduled], [null, null]);
  // A profile picked by hand outside the window survives the window ending.
  const picked = applySchedule({ profiles: [work], active: 'other', scheduled: 'work' }, monday(18));
  assert.equal(picked.active, 'other');
});

test('conversations in no section fall into the default sections', () => {
  const sections = { members: new Map([['C1', ['S1']]]), channels: 'SC', dms: 'SD' };
  const work = profile({
    rules: [
      { kind: 'section', id: 'SC', label: 'Channels', level: 'quiet' },
      { kind: 'section', id: 'SD', label: 'Direct messages', level: 'notify' },
    ],
  });
  assert.equal(resolveLevel(work, classify('C1', {}), sections), 'hide');
  assert.equal(resolveLevel(work, classify('C2', {}), sections), 'quiet');
  assert.equal(resolveLevel(work, classify('D1', { is_im: true, user: 'U1' }), sections), 'notify');
  assert.equal(resolveLevel(work, classify('G1', { is_mpim: true }), sections), 'notify');
});

test('notificationChannel reads the shapes Slack passes', () => {
  assert.equal(notificationChannel({ message: { channel: 'C1' }, modelObject: { id: 'C1' } }), 'C1');
  assert.equal(notificationChannel({ modelObject: { id: 'D2' } }), 'D2');
  assert.equal(notificationChannel({ deeplink_url: 'slack://channel?team=T1&id=C3&message=1.2' }), 'C3');
  assert.equal(notificationChannel({ title: 'x' }), undefined);
});

test('nextProfileName skips names already taken', () => {
  assert.equal(nextProfileName([]), 'New profile');
  assert.equal(nextProfileName([{ name: 'New profile' }]), 'New profile 2');
  assert.equal(nextProfileName([{ name: 'New profile' }, { name: 'New profile 3' }]), 'New profile 2');
  assert.equal(nextProfileName([{ name: 'Work' }]), 'New profile');
});

test('pages migrate old ids, drop junk, and match their rows and views', () => {
  const focus = coerceState({
    profiles: [
      { id: 'p', pages: ['saved', 'bogus id', 'Vall_threads', 'threads', 'CodeChannelsBrowser', 4, 'toString'] },
    ],
  }).profiles[0]!;
  assert.deepEqual(focus.pages, ['Pbookmarks', 'Vall_threads', 'CodeChannelsBrowser', 'toString']);
  assert.equal(pageForView(focus, 'toString'), 'toString');
  assert.equal(pageForRow(focus, 'Pbookmarks'), 'Pbookmarks');
  assert.equal(pageForRow(focus, 'Pdrafts'), undefined);
  assert.equal(pageForView(focus, 'LaterList'), 'Pbookmarks');
  assert.equal(pageForView(focus, 'CodeChannelsBrowser'), 'CodeChannelsBrowser');
  assert.equal(pageForView(focus, 'C123'), undefined);
  assert.deepEqual(coerceState({ profiles: [{ id: 'q' }] }).profiles[0]!.pages, []);
});

test('coerceSidebarPages keeps valid pages once, labelling any without a label', () => {
  assert.deepEqual(
    coerceSidebarPages([
      { id: 'Punreads', label: 'Unreads' },
      { id: 'Punreads', label: 'Again' },
      { id: 'CodeChannelsBrowser', label: '' },
      { id: 'bad id', label: 'Nope' },
      'Pdrafts',
      null,
    ]),
    [
      { id: 'Punreads', label: 'Unreads' },
      { id: 'CodeChannelsBrowser', label: 'Code channels browser' },
    ],
  );
  assert.equal(coerceSidebarPages([]), null);
  assert.equal(coerceSidebarPages({ id: 'Punreads' }), null);
});

test('pageLabel falls back to a readable row key', () => {
  assert.equal(pageLabel('Pbookmarks'), 'Saved');
  assert.equal(pageLabel('CodeChannelsBrowser'), 'Code channels browser');
  assert.equal(pageLabel('Pbrowse-apps'), 'Browse apps');
  assert.equal(pageLabel('PeopleBrowser'), 'People browser');
  assert.equal(pageLabel('X', [{ id: 'X', label: 'Seen' }]), 'Seen');
});

test('profiles grey out Slack unless told not to', () => {
  const [on, off] = coerceState({ profiles: [{ id: 'a' }, { id: 'b', grey: false }] }).profiles;
  assert.equal(on!.grey, true);
  assert.equal(off!.grey, false);
  assert.equal(newProfile().grey, true);
});
