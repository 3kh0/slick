import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProfile, type Profile } from './rules.ts';
import { countRules, dayPreset, describeDays, describeWindow, listPhrase, summarize } from './summary.ts';

const rule = (kind: Profile['rules'][number]['kind'], id: string) => ({
  kind,
  id,
  label: id,
  level: 'notify' as const,
});

test('dayPreset and describeDays name the common sets', () => {
  assert.equal(dayPreset([5, 4, 3, 2, 1]), 'weekdays');
  assert.equal(dayPreset([6, 0]), 'weekends');
  assert.equal(dayPreset([0, 1, 2, 3, 4, 5, 6, 6]), 'everyday');
  assert.equal(dayPreset([1, 3]), 'custom');
  assert.equal(describeDays([1, 2, 3, 4, 5]), 'Weekdays');
  assert.equal(describeDays([5, 1, 3]), 'Mon, Wed, Fri');
  assert.equal(describeDays([1, 2, 3, 4, 5, 6]), 'Mon–Sat');
  assert.equal(describeDays([4, 0, 1, 2]), 'Sun–Tue, Thu');
  assert.equal(describeDays([2, 3]), 'Tue, Wed');
  assert.equal(describeDays([]), 'No days');
});

test('listPhrase joins with commas and a final "and"', () => {
  assert.equal(listPhrase([]), '');
  assert.equal(listPhrase(['a']), 'a');
  assert.equal(listPhrase(['a', 'b']), 'a and b');
  assert.equal(listPhrase(['a', 'b', 'c']), 'a, b and c');
});

test('countRules counts each kind with the right noun', () => {
  const profile = { rules: [rule('person', 'U1'), rule('channel', 'C1'), rule('channel', 'C2'), rule('person', 'U2')] };
  assert.equal(countRules(profile), '2 channels and 2 people');
  assert.equal(countRules({ rules: [rule('mpim', 'G1'), rule('section', 'S1')] }), '1 section and 1 group DM');
  assert.equal(countRules({ rules: [] }), '');
});

test('describeWindow notes windows that end the next day', () => {
  assert.equal(describeWindow({ days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }), 'Weekdays, 09:00 to 17:00');
  assert.equal(
    describeWindow({ days: [0, 6], start: '22:00', end: '07:00' }, (time) => `[${time}]`),
    'Weekends, [22:00] to [07:00] the next day',
  );
});

test('summarize describes mode, schedule and status', () => {
  const base = newProfile('Work');
  assert.equal(summarize(base), 'Hides everything');
  assert.equal(summarize({ ...base, mode: 'hide' }), 'Nothing hidden yet');
  assert.equal(
    summarize({
      ...base,
      rules: [rule('channel', 'C1')],
      schedule: [
        { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' },
        { days: [6], start: '10:00', end: '12:00' },
      ],
      status: { enabled: true, text: '', emoji: '', dnd: false },
    }),
    'Only 1 channel · Weekdays, 09:00 to 17:00 (+1 more) · Sets your status',
  );
  assert.equal(
    summarize({ ...base, mode: 'hide', rules: [rule('person', 'U1')], status: { ...base.status, dnd: true } }),
    'Everything except 1 person · Pauses notifications',
  );
  assert.equal(
    summarize({ ...base, mode: 'hide', pages: ['Vall_threads', 'Pbookmarks'] }),
    'Nothing hidden yet · Hides Threads and Saved',
  );
  assert.equal(
    summarize({ ...base, mode: 'hide', pages: ['Punreads', 'Pdrafts', 'Pbrowse-huddles'] }),
    'Nothing hidden yet · Hides 3 pages',
  );
});
