import assert from 'node:assert/strict';
import { test } from 'node:test';
import { altCall, formArgs, idsToRemember, routeFor, slackError, type RouteContext } from './sendAs.ts';

const ALT_MEMBER = 'U0ALT00001';
const ALT_ACCOUNT = 'U0ALTSAVED';

function context(overrides: Partial<RouteContext> = {}): RouteContext {
  const remembered = new Map<string, string>();
  return {
    acting: null,
    alts: new Map([[ALT_MEMBER, ALT_ACCOUNT]]),
    authorOf: () => undefined,
    remembered: (id) => remembered.get(id),
    ...overrides,
  };
}

test('sends follow the selected account, and stay as you otherwise', () => {
  assert.equal(routeFor('chat.postMessage', { channel: 'C1' }, context()), null);
  assert.equal(routeFor('chat.postMessage', { channel: 'C1' }, context({ acting: ALT_ACCOUNT })), ALT_ACCOUNT);
  assert.equal(routeFor('chat.command', { command: '/x' }, context({ acting: ALT_ACCOUNT })), ALT_ACCOUNT);
});

test('read marks stay on your own account; the alt gets a copy separately', () => {
  const ctx = context({ acting: ALT_ACCOUNT });
  assert.equal(routeFor('conversations.mark', { channel: 'C1', ts: '1.1' }, ctx), null);
  assert.equal(routeFor('subscriptions.thread.mark', { channel: 'C1', thread_ts: '1.1', ts: '1.2' }, ctx), null);
});

test('the pending copy marker routes a send even after switching back', () => {
  assert.equal(routeFor('chat.postMessage', { send_as_user_id: ALT_MEMBER }, context()), ALT_ACCOUNT);
});

test('a queued send never falls back to another sender if its saved account disappears', () => {
  const args = { send_as_user_id: 'U0STRANGER' };
  assert.equal(routeFor('chat.postMessage', args, context()), undefined);
  const ctx = context({ acting: ALT_ACCOUNT, signedInMember: 'U0MAIN' });
  assert.equal(routeFor('chat.postMessage', args, ctx), undefined);
  assert.equal(routeFor('chat.postMessage', { send_as_user_id: 'U0MAIN' }, ctx), null);
});

test('retries go out as whoever sent the original', () => {
  const ctx = context({ remembered: (id) => (id === 'msg-1' ? ALT_ACCOUNT : undefined) });
  assert.equal(routeFor('chat.postMessage', { client_msg_id: 'msg-1' }, ctx), ALT_ACCOUNT);
});

test('edits and deletes go out as the message author, whoever is selected', () => {
  const ctx = context({ acting: null, authorOf: (_c, ts) => (ts === '1.1' ? ALT_MEMBER : 'U0MAIN0001') });
  assert.equal(routeFor('chat.update', { channel: 'C1', ts: '1.1' }, ctx), ALT_ACCOUNT);
  assert.equal(routeFor('chat.delete', { channel: 'C1', ts: '1.1' }, ctx), ALT_ACCOUNT);
  const mine = context({ acting: ALT_ACCOUNT, authorOf: () => 'U0MAIN0001' });
  assert.equal(routeFor('chat.update', { channel: 'C1', ts: '2.2' }, mine), null);
});

test('uploads complete as whoever owns the file', () => {
  const ctx = context({ remembered: (id) => (id === 'F1' ? ALT_ACCOUNT : undefined) });
  assert.equal(routeFor('files.completeUpload', { files: JSON.stringify([{ id: 'F1' }]) }, ctx), ALT_ACCOUNT);
  assert.equal(routeFor('files.completeUpload', { files: '[{"id":"F2"}]' }, ctx), null);
});

test('only scheduled drafts follow the selected account', () => {
  const ctx = context({ acting: ALT_ACCOUNT });
  assert.equal(routeFor('drafts.create', { date_scheduled: '1700000000' }, ctx), ALT_ACCOUNT);
  assert.equal(routeFor('drafts.create', {}, ctx), null);
  assert.equal(routeFor('drafts.create', { date_scheduled: 0 }, ctx), null);
  assert.equal(routeFor('drafts.update', { draft_id: 'Dr1', date_scheduled: 1700000000 }, ctx), ALT_ACCOUNT);
  assert.equal(routeFor('drafts.update', { draft_id: 'Dr1' }, ctx), null);
  assert.equal(routeFor('drafts.delete', { draft_id: 'Dr1', date_scheduled: 1700000000 }, ctx), null);
});

test("the signed-in account's drafts stay its own", () => {
  const none = () => undefined;
  assert.deepEqual(altCall('chat.postMessage', { channel: 'C1', draft_id: 'Dr1' }, none), {
    method: 'chat.postMessage',
    args: { channel: 'C1' },
    signedInDraft: 'Dr1',
  });
  const scheduled = altCall(
    'drafts.update',
    { draft_id: 'Dr1', client_last_updated_ts: '1.0', date_scheduled: 1700000000 },
    none,
  );
  assert.equal(scheduled.method, 'drafts.create');
  assert.equal(scheduled.signedInDraft, 'Dr1');
  assert.equal(scheduled.args.date_scheduled, 1700000000);
  assert.equal(typeof scheduled.args.client_msg_id, 'string');
  assert.ok(!('draft_id' in scheduled.args) && !('client_last_updated_ts' in scheduled.args));
  const alts = (id: string) => (id === 'Dr2' ? ALT_ACCOUNT : undefined);
  assert.deepEqual(altCall('drafts.update', { draft_id: 'Dr2' }, alts), {
    method: 'drafts.update',
    args: { draft_id: 'Dr2' },
  });
  assert.deepEqual(altCall('chat.postMessage', { channel: 'C1', draft_id: 'd77cc967-0c7f' }, none), {
    method: 'chat.postMessage',
    args: { channel: 'C1' },
  });
  assert.deepEqual(altCall('chat.postMessage', { channel: 'C1' }, none), {
    method: 'chat.postMessage',
    args: { channel: 'C1' },
  });
});

test('methods outside the allowlist never route', () => {
  assert.equal(
    routeFor('users.admin.setInactive', { send_as_user_id: ALT_MEMBER }, context({ acting: ALT_ACCOUNT })),
    null,
  );
  assert.equal(routeFor('conversations.history', { channel: 'C1' }, context({ acting: ALT_ACCOUNT })), null);
});

test('form args drop the token and the pending marker, and stringify the rest', () => {
  const form = formArgs({
    token: 'x',
    send_as_user_id: ALT_MEMBER,
    channel: 'C1',
    unfurl: [],
    as_user: true,
    n: 2,
    skip: undefined,
  });
  assert.deepEqual(form, { channel: 'C1', unfurl: '[]', as_user: 'true', n: '2' });
});

test('remembers ids that later calls refer to', () => {
  assert.deepEqual(idsToRemember('chat.postMessage', { client_msg_id: 'm' }, { ok: true }), ['m']);
  assert.deepEqual(idsToRemember('files.getUploadURL', {}, { ok: true, file: 'F9' }), ['F9']);
  assert.deepEqual(idsToRemember('drafts.create', {}, { ok: true, draft: { id: 'Dr1' } }), ['Dr1']);
});

test('errors look like Slack API errors', () => {
  const error = slackError('chat.postMessage', {}, { ok: false, error: 'not_in_channel' }) as Error & {
    data: { error: string };
  };
  assert.equal(error.name, 'not_in_channel');
  assert.equal(error.data.error, 'not_in_channel');
});
