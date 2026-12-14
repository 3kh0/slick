import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mpimLabel, viewConversation, withoutHiddenChannels } from './surfaces.ts';

test('mpimLabel names the other people, or falls back to the handles', () => {
  const names: Record<string, string> = { U1: 'Ada', U2: 'Grace', U3: 'Me' };
  const nameOf = (id: string) => names[id];
  assert.equal(mpimLabel({ name: '@ada,grace', members: ['U1', 'U3', 'U2'] }, nameOf, 'U3'), 'Ada, Grace');
  assert.equal(mpimLabel({ name: '@ada,grace', members: ['U1', 'U9'] }, nameOf), 'ada, grace');
  assert.equal(mpimLabel({ name: 'mpdm-ada--grace-1' }), 'ada, grace');
  assert.equal(mpimLabel(undefined), 'Group DM');
});

test('viewConversation finds the channel behind a thread pane', () => {
  assert.equal(viewConversation({ id: 'thread', viewType: 'Thread', params: { threadId: 'C123-1797.0001' } }), 'C123');
  assert.equal(viewConversation({ id: 'C456', viewType: 'Channel' }), 'C456');
  assert.equal(viewConversation({ id: 'Vall_threads' }), 'Vall_threads');
  assert.equal(viewConversation(null), undefined);
});

test('withoutHiddenChannels drops hidden conversations from section menus and keeps the rest as is', () => {
  const hides = (id: unknown) => id === 'CX';
  const quiet = { channelsOrdered: ['CX'], mutedHiddenChannelsOrdered: ['C1'] };
  const sections = { S1: { channelsOrdered: ['CX', 'C1'], readHiddenChannelsOrdered: ['CX', 'C2'] }, S2: quiet };
  const out = withoutHiddenChannels(sections, hides);
  assert.deepEqual(out.S1, { channelsOrdered: ['CX', 'C1'], readHiddenChannelsOrdered: ['C2'] });
  assert.equal(out.S2, quiet);
  assert.equal(withoutHiddenChannels({ S2: quiet }, hides).S2, quiet);
});
