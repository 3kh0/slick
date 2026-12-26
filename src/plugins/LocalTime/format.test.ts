import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localTime, messageTime, otherLocalTime } from './format.ts';

const noon = Date.UTC(2026, 10, 6, 12, 0);

test('localTime formats the zone in 12-hour form', () => {
  assert.equal(localTime('UTC', true, noon), '12:00 PM');
});

test('localTime formats in 24-hour form', () => {
  assert.equal(localTime('Asia/Tokyo', false, noon), '21:00');
});

test('localTime returns nothing without a zone or with an invalid one', () => {
  assert.equal(localTime(undefined, true, noon), '');
  assert.equal(localTime('', true, noon), '');
  assert.equal(localTime('Not/AZone', true, noon), '');
});

test('messageTime reads the send time from a Slack ts', () => {
  assert.equal(messageTime('1762398000.123456'), 1762398000123);
  assert.equal(messageTime(undefined), undefined);
  assert.equal(messageTime('not-a-ts'), undefined);
});

test('a sent time uses the zone offset in effect on that date', () => {
  // US DST starts 2026-03-08 at 2:00 local (07:00 UTC).
  const before = messageTime('1772951400.000000'); // 2026-03-08 06:30 UTC, 1:30 EST
  const after = messageTime('1772955000.000000'); // 2026-03-08 07:30 UTC, 3:30 EDT
  assert.equal(localTime('America/New_York', false, before!), '01:30');
  assert.equal(localTime('America/New_York', false, after!), '03:30');
});

test('otherLocalTime hides a sent time that matches the viewer', () => {
  const at = Date.UTC(2026, 10, 6, 12, 0);
  assert.equal(otherLocalTime('UTC', 'UTC', true, at), '');
  assert.equal(otherLocalTime('Asia/Tokyo', 'UTC', false, at), '21:00');
});
