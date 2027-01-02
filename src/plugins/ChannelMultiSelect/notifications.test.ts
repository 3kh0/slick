import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notificationSettings, tomorrow } from './notifications.ts';

const now = new Date(2026, 11, 31, 22, 47);
const midnight = new Date(2027, 0, 1);

test('Until tomorrow follows the next day’s notification schedule across a year boundary', () => {
  const expected = (hours: number, minutes = 0) => new Date(2027, 0, 1, hours, minutes).getTime() / 1000;
  assert.equal(tomorrow({}, now), expected(9));
  const custom = {
    dnd_end_hour: '08:00',
    dnd_days: 'custom',
    dnd_enabled_friday: 'partial',
    dnd_before_friday: '10:30',
  };
  assert.equal(tomorrow(custom, now), expected(10, 30));
  assert.equal(tomorrow({ ...custom, dnd_enabled_friday: 'disabled' }, now), expected(8));
});

test('only a shared level gets a checkmark, including global defaults and Slack’s legacy Nothing value', () => {
  const userPrefs = {
    all_notifications_prefs: {
      global: { global_desktop: 'mentions_dms', global_mobile: 'mentions_dms' },
      channels: {
        A: { desktop: 'nothing' },
        B: { desktop: 'everything' },
        C: { muted: true },
      },
    },
  };
  const settings = (...ids: string[]) =>
    notificationSettings({ userPrefs, mutedChannels: { D: { isMuted: true } } }, new Set(ids), now);
  assert.equal(settings('A', 'E').current, 'mentions_dms');
  assert.equal(settings('A', 'B').current, undefined);
  assert.equal(settings('C', 'D').current, 'mute');
  assert.deepEqual([...settings('A', 'B', 'E').separateMobile], ['B']);
});

test('temporary mute durations ignore expired overrides and distinguish mixed selections', () => {
  const userPrefs = {
    all_notifications_prefs: {
      channels: {
        A: { temp_mute_expiration_ts: String(tomorrow({}, now) + 30) },
        B: { temp_mute_expiration_ts: midnight.getTime() / 1000 + 3600 },
        C: { temp_mute_expiration_ts: now.getTime() / 1000 - 10, desktop: 'everything' },
      },
    },
  };
  const settings = (...ids: string[]) => notificationSettings({ userPrefs }, new Set(ids), now);
  assert.equal(settings('A').duration, 'tomorrow');
  assert.equal(settings('B').duration, 'hour');
  assert.equal(settings('A', 'B').duration, undefined);
  assert.equal(settings('A', 'B').current, 'mute');
  assert.equal(settings('C').current, 'everything');
});
