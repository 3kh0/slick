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

test('messageTime reads a Slack ts as milliseconds', () => {
  assert.equal(messageTime('1794052800.000200'), 1794052800000);
  assert.equal(messageTime(undefined), undefined);
  assert.equal(messageTime(''), undefined);
  assert.equal(messageTime('pending'), undefined);
});

test('otherLocalTime shows the time in their zone when the message was sent', () => {
  const sent = messageTime(String(noon / 1000));
  assert.ok(sent);
  assert.equal(otherLocalTime('Asia/Tokyo', 'Europe/London', true, sent), '9:00 PM');
  assert.equal(otherLocalTime('Europe/Lisbon', 'Europe/London', true, sent), '');
});
