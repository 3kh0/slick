import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SlackMember } from '$slick';
import { type ItemType, makeItem, type Options } from './layout.ts';
import {
  celebrationOf,
  celebrationText,
  cut,
  cutStatus,
  type Facts,
  factsOf,
  fillLink,
  fillTemplate,
  roleOf,
  type StatusContext,
  statusOf,
  textOf,
} from './text.ts';

const now = Date.UTC(2026, 10, 6, 12, 0);
const sent = `${now / 1000 - 3600}.000100`;
const person = {
  id: 'U1',
  name: 'sam',
  tz: 'Asia/Tokyo',
  profile: {
    display_name: 'sammy',
    real_name: 'Sam van Dyk',
    first_name: 'Sam',
    last_name: 'van Dyk',
    pronouns: 'they/them',
    title: 'Designer of  many things',
  },
} as SlackMember;
const facts = (member: SlackMember = person, name = 'sammy', raw = member): Facts =>
  factsOf(
    { id: 'U1', person: true, name, ts: sent },
    member,
    raw,
    { id: 'U9', zone: 'UTC', time24: false },
    false,
    now,
  );
const text = (type: ItemType, options: Partial<Options> = {}, about = facts()) =>
  textOf(makeItem(1, type, options), about, now);

test('names can be shortened, and hidden when they repeat', () => {
  assert.equal(text('display'), 'sammy');
  assert.equal(text('full'), 'Sam van Dyk');
  assert.equal(text('full', { part: 'first' }), 'Sam');
  assert.equal(text('full', { part: 'short' }), 'Sam v.');
  assert.equal(text('username'), '@sam');
  assert.equal(text('username', { at: false }), 'sam');

  const same = facts({ ...person, profile: { ...person.profile, display_name: '' } }, 'SAM VAN DYK');
  assert.equal(text('full', {}, same), '');
  assert.equal(text('full', { hideSame: false }, same), 'Sam van Dyk');

  const first = facts(person, 'sam');
  assert.equal(text('full', { part: 'first' }, first), '');
  assert.equal(text('full', { part: 'short' }, first), 'Sam v.');
  assert.equal(text('full', { part: 'first', hideSame: false }, first), 'Sam');
});

test('a nickname changes the display name and nothing else', () => {
  const nicknamed = { ...person, profile: { ...person.profile, display_name: 'Boss', real_name: 'Boss' } };
  const about = facts(nicknamed, 'Boss', person);
  assert.equal(text('display', {}, about), 'Boss');
  assert.equal(text('display', { nickname: false }, about), 'sammy');
  assert.equal(text('full', {}, about), 'Sam van Dyk');
});

test('bots have a name and no personal details', () => {
  const bot = factsOf(
    { id: 'B1', person: false, name: 'Deploys', ts: sent },
    person,
    person,
    { id: 'U9', zone: 'UTC', time24: false },
    false,
    now,
  );
  assert.equal(text('display', { nickname: false }, bot), 'Deploys');
  for (const type of ['full', 'username', 'pronouns', 'title', 'localTime', 'role'] as const)
    assert.equal(text(type, {}, bot), '', type);
});

test('long text is cut by letters, not by code units', () => {
  assert.equal(text('title', { max: 8 }), 'Designer…');
  assert.equal(cut('👩‍💻', 24), '👩‍💻');
  assert.equal(cut('😀😀😀', 2), '😀😀…');
});

test('a status is cut by what it draws, never inside an escape or emoji code', () => {
  assert.equal(cutStatus('Q&amp;A :rocket: soon', 7), 'Q&amp;A :rocket: s…');
  assert.equal(cutStatus('Q&amp;A :rocket:', 5), 'Q&amp;A :rocket:');
  assert.equal(cutStatus('hi :wave::skin-tone-3: you', 4), 'hi :wave::skin-tone-3:…');
  assert.equal(cutStatus('👋 away', 1), '👋…');
});

test('local time follows when the message was sent, or now', () => {
  assert.equal(text('localTime'), '8:00 PM for them');
  assert.equal(text('localTime', { moment: 'now', clock: '24' }), '21:00 for them');
  const here = facts({ ...person, tz: 'UTC' });
  assert.equal(text('localTime', {}, here), '');
  assert.equal(text('localTime', { hideSame: false }, here), '11:00 AM for them');
});

test('templates leave out what a person has not set', () => {
  assert.equal(fillTemplate('{first} ({pronouns})', facts()), 'Sam (they/them)');
  const without = facts({ ...person, profile: { ...person.profile, pronouns: '' } });
  assert.equal(fillTemplate('{first} ({pronouns})', without), 'Sam');
  assert.equal(fillTemplate('({pronouns})', without), '');
  assert.equal(fillTemplate('Hi {nope}', facts()), 'Hi {nope}');
  assert.equal(fillTemplate('sent {time}', facts()), 'sent 11:00 AM');
});

test('links are escaped, complete and on the web', () => {
  assert.equal(fillLink('https://x.test/{id}?q={title}', facts()), 'https://x.test/U1?q=Designer%20of%20many%20things');
  assert.equal(
    fillLink('https://x.test/{pronouns}', facts({ ...person, profile: { ...person.profile, pronouns: '' } })),
    undefined,
  );
  const sly = facts({ ...person, name: '../../admin?x=#' });
  assert.equal(fillLink('https://x.test/u/{username}', sly), 'https://x.test/u/..%2F..%2Fadmin%3Fx%3D%23');
  for (const url of ['javascript:alert({id})', 'file:///etc/{id}', 'slack://x', 'x.test', ''])
    assert.equal(fillLink(url, facts()), undefined, url);
});

test('statuses expire, and huddles stand in for an empty one', () => {
  const status = (profile: object, context?: StatusContext) =>
    statusOf({ id: 'U1', profile } as SlackMember, now, context);
  const none = { emoji: '', text: '', huddle: false };
  assert.deepEqual(status({ status_emoji: ':tada:', status_text: 'Out' }), { ...none, emoji: 'tada', text: 'Out' });
  assert.deepEqual(status({ status_emoji: ':tada:', status_expiration: now / 1000 - 1 }), none);
  const huddle = { huddle_state: 'in_a_huddle', huddle_state_expiration_ts: now / 1000 + 60 };
  assert.equal(status(huddle).emoji, 'headphones');
  assert.equal(status({ ...huddle, status_emoji: ':tada:' }).emoji, 'tada');
  assert.equal(status({ ...huddle, huddle_state_expiration_ts: 1 }).emoji, '');

  const apart = { separateHuddles: true };
  assert.deepEqual(status({ ...huddle, huddle_state_channel_id: 'C1' }, apart), { ...none, huddle: true });
  assert.deepEqual(status(huddle, apart), none);
});

test('the statuses Slack sets itself show when there is no other', () => {
  const status = (type: string, profile: object = {}) =>
    statusOf({ id: 'U1', profile } as SlackMember, now, { automatic: { type } });
  assert.deepEqual(status('scheduled_dnd'), { emoji: 'mantelpiece_clock', text: 'Outside work hours', huddle: false });
  assert.deepEqual(status('focus_mode'), { emoji: 'telescope', text: 'In focus mode', huddle: false });
  assert.equal(status('focus_mode', { status_emoji: ':tada:' }).emoji, 'tada');
  const automatic = { type: 'focus_mode', emoji: 'books', text: 'Studying' };
  assert.equal(statusOf({ id: 'U1', profile: {} } as SlackMember, now, { automatic }).text, 'Studying');
});

test('roles name the highest one', () => {
  const role = (flags: object) => roleOf({ id: 'U1', ...flags } as SlackMember);
  assert.equal(role({ is_admin: true, is_owner: true }), 'Owner');
  assert.equal(role({ is_admin: true }), 'Admin');
  assert.equal(role({ is_ultra_restricted: true }), 'Guest');
  assert.equal(role({}), '');
  assert.equal(text('role', { guests: true }, facts({ ...person, is_admin: true })), '');
});

test('new hires and anniversaries show for a few days', () => {
  const today = new Date(2026, 10, 6, 12);
  assert.deepEqual(celebrationOf('2026-11-01', today), { type: 'new' });
  assert.equal(celebrationOf('2026-10-01', today), undefined);
  assert.deepEqual(celebrationOf('2024-11-06', today), { type: 'years', years: 2 });
  assert.deepEqual(celebrationOf('2025-11-05', today), { type: 'years', years: 1 });
  assert.equal(celebrationOf('2024-10-20', today), undefined);
  for (const bad of ['', 'soon', undefined, 5]) assert.equal(celebrationOf(bad, today), undefined);
  assert.equal(celebrationText({ type: 'years', years: 1 }).text, '1 year');
});
