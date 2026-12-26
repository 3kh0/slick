import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  broadcastWarningKey,
  guardBroadcast,
  overrideId,
  restrictedAccess,
  restrictionKey,
  type RestrictedChannel,
} from './access.ts';

const allowed = { readOnly: false, threadOnly: false };
const posting: RestrictedChannel = { properties: { posting_restricted_to: { type: ['admin'] } } };

test('admin-only posting warns while unrestricted replies remain available', () => {
  assert.deepEqual(restrictedAccess(posting, 'UADMIN', allowed), { readOnly: false, threadOnly: true });
  const all = { properties: { ...posting.properties, threads_restricted_to: { type: ['org_admin'] } } };
  assert.deepEqual(restrictedAccess(all, 'UADMIN', allowed), { readOnly: true, threadOnly: false });
});

test('ordinary restrictions, explicitly allowed users and public channels are left alone', () => {
  assert.equal(restrictedAccess(posting, 'UADMIN', { readOnly: true, threadOnly: false }), null);
  assert.equal(restrictedAccess(posting, 'UADMIN', { readOnly: false, threadOnly: true }), null);
  assert.equal(restrictedAccess({ properties: {} }, 'UADMIN', allowed), null);
  assert.equal(restrictedAccess(undefined, 'UADMIN', allowed), null);
  assert.equal(restrictedAccess(posting, undefined, allowed), null);
  assert.equal(
    restrictedAccess(
      { properties: { posting_restricted_to: { type: ['admin'], user: ['UADMIN'] } } },
      'UADMIN',
      allowed,
    ),
    null,
  );
  assert.equal(
    restrictedAccess({ properties: { posting_restricted_to: { type: ['admin', 'member'] } } }, 'UADMIN', allowed),
    null,
  );
});

test('Post anyway expires after policy or account changes', () => {
  const ignored = restrictionKey(posting, 'UADMIN');
  assert.equal(restrictedAccess(posting, 'UADMIN', allowed, ignored), null);
  assert.ok(restrictedAccess(posting, 'UOTHER', allowed, ignored));
  const changed = { properties: { posting_restricted_to: { type: ['admin', 'org_admin'] } } };
  assert.ok(restrictedAccess(changed, 'UADMIN', allowed, ignored));
});

test('accepts role-shaped rules and rejects mixed rules regardless of input order', () => {
  const policy = (rule: { role?: string[]; type?: string[]; user?: string[] }) => ({
    properties: { posting_restricted_to: rule },
  });
  for (const rule of [{ role: ['admin'] }, { role: ['org_admin'], type: ['admin'] }]) {
    assert.deepEqual(restrictedAccess(policy(rule), 'UADMIN', allowed), { readOnly: false, threadOnly: true });
    assert.ok(broadcastWarningKey(policy(rule), 'UADMIN', allowed));
  }
  for (const rule of [
    { role: ['admin', 'member'] },
    { role: ['member', 'admin'] },
    { role: ['admin'], type: ['member'] },
    { role: ['admin'], user: ['UADMIN'] },
    { role: [] },
  ]) {
    assert.equal(restrictedAccess(policy(rule), 'UADMIN', allowed), null);
    assert.equal(broadcastWarningKey(policy(rule), 'UADMIN', allowed), undefined);
  }
});

test('does not clear native restrictions or offer to override a native block', () => {
  const native = { readOnly: false, threadOnly: true };
  const reply = { properties: { threads_restricted_to: { role: ['admin'] } } };
  assert.deepEqual(restrictedAccess(reply, 'UADMIN', native), { readOnly: true, threadOnly: true });
  assert.equal(restrictedAccess(reply, 'UADMIN', native, restrictionKey(reply, 'UADMIN')), null);
  assert.equal(broadcastWarningKey(posting, 'UADMIN', native), undefined);
  assert.equal(broadcastWarningKey(posting, 'UADMIN', { readOnly: true, threadOnly: false }), undefined);
});

test('the account/channel override never suppresses the per-send broadcast warning', () => {
  assert.notEqual(overrideId('C1', 'U1'), overrideId('C1', 'U2'));
  assert.notEqual(overrideId('C1', 'U1'), overrideId('C2', 'U1'));
  const key = restrictionKey(posting, 'UADMIN');
  assert.equal(restrictedAccess(posting, 'UADMIN', allowed, key), null);
  assert.equal(broadcastWarningKey(posting, 'UADMIN', allowed), key);
});

const outgoing = { channelId: 'C1', replyToTs: '123.4', shouldBroadcast: true };

function fixture() {
  const abort = new AbortController();
  const calls: unknown[][] = [];
  let key: string | undefined = 'policy-v1';
  const prompts: ((proceed: boolean) => void)[] = [];
  const dispatch = (action: unknown): unknown => (action as (next: typeof dispatch) => unknown)(dispatch);
  const send = guardBroadcast(
    (channel) => (channel === 'C1' ? key : undefined),
    () => new Promise<boolean>((resolve) => prompts.push(resolve)),
    abort.signal,
  )((...args: unknown[]) => () => {
    calls.push(args);
    return 'native-result';
  });
  return {
    send: (options: typeof outgoing | Partial<typeof outgoing>, ...rest: unknown[]) => dispatch(send(options, ...rest)),
    updateKey: (next?: string) => {
      key = next;
    },
    prompts,
    calls,
    abort,
  };
}

test('a restricted broadcast prompts and only confirmed sends reach the native thunk unchanged', async () => {
  const f = fixture();
  const draft = { ...outgoing, delta: { ops: ['sample draft'] }, pendingFileIds: ['F1'] };
  const first = f.send(draft);
  assert.equal(f.calls.length, 0);
  f.prompts[0]!(false);
  await assert.rejects(Promise.resolve(first), /held this reply back/);
  assert.equal(f.calls.length, 0);
  const second = f.send(draft, 'rest');
  assert.equal(f.prompts.length, 2);
  f.prompts[1]!(true);
  assert.equal(await second, 'native-result');
  assert.deepEqual(f.calls, [[draft, 'rest']]);
  assert.equal(f.calls[0]![0], draft);
});

test('ordinary replies, top-level posts, hidden broadcasts with false, and other channels pass through', () => {
  const f = fixture();
  for (const draft of [
    { ...outgoing, shouldBroadcast: false },
    { channelId: 'C1', replyToTs: '123.4' },
    { channelId: 'C1', shouldBroadcast: true },
    { ...outgoing, channelId: 'C2' },
  ])
    assert.equal(f.send(draft), 'native-result');
  assert.equal(f.prompts.length, 0);
  assert.equal(f.calls.length, 4);
});

test('a pending confirmation cannot send after account/policy/native access changes or plugin stops', async () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => f.updateKey('policy-v2'),
    (f: ReturnType<typeof fixture>) => f.updateKey(),
    (f: ReturnType<typeof fixture>) => f.abort.abort(),
  ]) {
    const f = fixture();
    const pending = f.send(outgoing);
    change(f);
    f.prompts[0]!(true);
    await assert.rejects(Promise.resolve(pending), /held this reply back/);
    assert.equal(f.calls.length, 0);
  }
});
