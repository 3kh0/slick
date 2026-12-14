import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conversation, messageText, redactMessage, sampleFor } from './message.ts';

const state = {
  bootData: { user_id: 'U2', team_id: 'T1' },
  channels: { C1: { is_channel: true, is_private: true, name: 'news' } },
  members: { U1: { name: 'Kay' } },
};
const message = {
  user: 'U1',
  text: 'sensitive <@U2> <!here>',
  ts: '10.111111',
  thread_ts: '9.111111',
  files: [{ name: 'secret.pdf' }],
  attachments: [{ fallback: 'confidential' }],
  blocks: [
    {
      type: 'rich_text',
      elements: [
        {
          type: 'rich_text_section',
          elements: [
            { type: 'usergroup', usergroup_id: 'S1' },
            { type: 'broadcast', range: 'channel' },
          ],
        },
      ],
    },
  ],
};
const sample = sampleFor(
  { name: 'showNotification', isCall: false, senderId: 'U1', channelId: 'C1', originalMessage: message },
  state,
);

test('source metadata covers DMs, groups, private channels, thread replies and structured mentions', () => {
  assert.deepEqual(sample.workspace, ['T1']);
  assert.equal(sample.conversation, 'private');
  assert.deepEqual(sample.author, ['person']);
  assert.deepEqual(sample.mention, ['me', 'here', 'group', 'channel']);
  assert.deepEqual(sample.kind, ['reply', 'file', 'attachment', 'text']);
  assert.equal(conversation('D1'), 'dm');
  assert.equal(conversation('G1', { is_private: true, is_mpim: true }), 'group');
  assert.equal(conversation('C2', { is_channel: true }), 'public');
  assert.equal(conversation('C3'), '');
});

test('redacted copies drop content, and sender identity when anonymous, without touching the original', () => {
  const source = { ...message, channel: 'C1', bot_profile: { name: 'Deploys' }, _ignore_dnd: true };
  assert.deepEqual(redactMessage(source, false), {
    text: 'New message',
    ts: '10.111111',
    thread_ts: '9.111111',
    channel: 'C1',
    _ignore_dnd: true,
    user: 'U1',
    bot_profile: { name: 'Deploys' },
  });
  assert.deepEqual(redactMessage(source, true), {
    text: 'New message',
    ts: '10.111111',
    thread_ts: '9.111111',
    channel: 'C1',
    _ignore_dnd: true,
  });
  assert.equal(source.text, 'sensitive <@U2> <!here>');
});

test('block-only messages, bot attachments and user groups match without querying Slack', () => {
  assert.equal(messageText({ blocks: [{ type: 'section', text: { text: 'Deployment' } }] }), 'Deployment');
  const bot = sampleFor(
    {
      name: 'showSavedItemNotification',
      isCall: false,
      teamId: 'T2',
      originalMessage: { bot_profile: { app_id: 'A1' }, attachments: [{ fallback: 'status' }] },
    },
    state,
  );
  assert.deepEqual(bot.author, ['bot', 'app']);
  assert.deepEqual(bot.workspace, ['T2', 'T1']);
  assert.equal(bot.text, 'status');
});
