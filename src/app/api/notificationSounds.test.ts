import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNotificationSound } from './notificationSounds.ts';

const BASE = 'https://app.slack.com/client/T1/C1';

test('isNotificationSound: matches a hashed asset on slack-edge', () => {
  assert.ok(isNotificationSound('https://a.slack-edge.com/abc/sounds/boop-1a2b3c4d.mp3', BASE));
  assert.ok(isNotificationSound('https://slack-edge.com/knock_brush.ogg', BASE));
});

test('isNotificationSound: matches a same-origin asset', () => {
  assert.ok(isNotificationSound('/sounds/hummus.mp3', BASE));
});

test('isNotificationSound: rejects a lookalike from somewhere else', () => {
  // A file someone actually sent, which happens to be called boop.mp3.
  assert.equal(isNotificationSound('https://files.example.test/boop.mp3', BASE), false);
  // A Slack asset that is not a notification sound.
  assert.equal(isNotificationSound('https://a.slack-edge.com/sounds/applause.mp3', BASE), false);
  assert.equal(isNotificationSound('data:audio/mp3;base64,AAAA', BASE), false);
  assert.equal(isNotificationSound('not a url at all::', BASE), false);
});
