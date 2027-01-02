import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAction } from './actions.ts';

function host() {
  const calls: { name: string; args: object }[] = [];
  const controller = new AbortController();
  return {
    calls,
    controller,
    signal: controller.signal,
    active: () => !controller.signal.aborted,
    canLeave: (id: string) => id !== 'restricted',
    channel: (id: string) => ({ id, is_member: id !== 'gone', is_channel: true, is_general: id === 'required' }),
    dispatch: async (name: string, args: object) => {
      calls.push({ name, args });
      return { ok: true };
    },
  };
}
const noop = () => {};

test('leave waits for each channel, skips required channels and retains only failures', async () => {
  const h = host();
  const order: string[] = [];
  const failed = await runAction(
    { type: 'leave' },
    ['A', 'B', 'C', 'gone', 'required', 'restricted'],
    {
      ...h,
      dispatch: async (name, args) => {
        assert.equal(name, 'leaveConversationApi');
        const { channelId, closeOptimistically } = args as { channelId: string; closeOptimistically: boolean };
        assert.equal(closeOptimistically, false);
        order.push(channelId);
        if (channelId === 'B') throw Error('restricted');
        return { ok: channelId !== 'C' };
      },
    },
    noop,
  );
  assert.deepEqual(order, ['A', 'B', 'C']);
  assert.deepEqual([...failed], ['B', 'C']);
});

test('leave permissions are rechecked between requests and do not prevent other actions', async () => {
  const h = host();
  h.canLeave = () => h.calls.length === 0;
  const failed = await runAction({ type: 'leave' }, ['A', 'B'], h, noop);
  assert.equal(h.calls.length, 1);
  assert.equal(failed.size, 0);
  await runAction({ type: 'read' }, ['B', 'required'], h, noop);
  assert.deepEqual(h.calls[1].args, { channelIds: ['B', 'required'], displayCount: 2, reason: 'channel-multi-select' });
});

test('stopping midway prevents further leave requests', async () => {
  const h = host();
  await runAction({ type: 'leave' }, ['A', 'B'], h, () => h.controller.abort());
  assert.equal(h.calls.length, 1);
});

test('notifications only update the client after Slack accepts the batch', async () => {
  const h = host();
  const action = { type: 'notify', level: 'mentions_dms', separateMobile: new Set<string>() } as const;
  const ids = ['A', 'B'];
  const failed = await runAction(
    action,
    ids,
    {
      ...h,
      dispatch: async (name, args) => {
        await h.dispatch(name, args);
        return { ok: false };
      },
    },
    noop,
  );
  assert.deepEqual([...failed], ids);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, 'setMultiNotificationsChannelOverride');
  assert.deepEqual(h.calls[0].args, {
    channelIds: ids,
    prefs: [
      { name: 'desktop', value: 'mentions_dms', sync: true },
      { name: 'muted', value: 'false', sync: false },
    ],
    sync: true,
    reason: 'channel-multi-select',
  });
  h.calls.length = 0;
  assert.equal((await runAction(action, ids, h, noop)).size, 0);
  assert.equal(h.calls.length, 5);
  assert.deepEqual(h.calls[2].args, { name: 'muted', channelId: 'A', value: false, sync: false });
});

test('mute and unmute preserve the current notification level', async () => {
  for (const level of ['mute', 'unmute'] as const) {
    const h = host();
    await runAction({ type: 'notify', level }, ['A'], h, noop);
    assert.equal(h.calls.length, 2);
    assert.deepEqual(h.calls[1].args, { name: 'muted', channelId: 'A', value: level === 'mute', sync: false });
  }
});

test('moves share one native action for stars and sections and retain failed batches', async () => {
  const h = host();
  const ids = Array.from({ length: 52 }, (_, i) => String(i));
  const failed = await runAction(
    { type: 'move', section: { id: 'L1', type: 'stars' } },
    ids,
    {
      ...h,
      dispatch: async (name, args) => {
        const result = await h.dispatch(name, args);
        if (h.calls.length === 2) throw Error('failed');
        return result;
      },
    },
    noop,
  );
  assert.deepEqual([...failed], ids.slice(50));
  assert.equal(h.calls[0].name, 'performMoveManyChannelsToSection');
  assert.deepEqual(h.calls[1].args, {
    channelIds: ['50', '51'],
    channelSectionId: 'L1',
    reason: 'channel-multi-select',
  });
});

test('mark read targets only selected channels that still exist', async () => {
  const h = host();
  const failed = await runAction({ type: 'read' }, ['A', 'B', 'gone'], h, noop);
  assert.deepEqual([...failed], ['gone']);
  assert.deepEqual(h.calls, [
    { name: 'markChannelsAsRead', args: { channelIds: ['A', 'B'], displayCount: 2, reason: 'channel-multi-select' } },
  ]);
});

test('a temporary mute sends only the expiration time and leaves the channel level alone', async () => {
  const h = host();
  const ids = ['A', 'B'];
  await runAction({ type: 'notify', level: 'temporary', until: 1800000000 }, ids, h, noop);
  const pref = { name: 'temp_mute_expiration_ts', value: '1800000000', sync: false };
  assert.deepEqual(h.calls[0].args, { channelIds: ids, prefs: [pref], sync: false, reason: 'channel-multi-select' });
  assert.deepEqual(
    h.calls.slice(1).map((call) => call.args),
    ids.map((channelId) => ({ ...pref, channelId })),
  );
});

test('separate mobile levels are preserved and only unsuccessful channels stay selected', async () => {
  const h = host();
  const failed = await runAction(
    { type: 'notify', level: 'everything', separateMobile: new Set(['B']) },
    ['A', 'B', 'C'],
    {
      ...h,
      dispatch: async (name, args) => {
        await h.dispatch(name, args);
        return { ok: name !== 'setMultiNotificationsChannelOverride' || ('sync' in args && args.sync === true) };
      },
    },
    noop,
  );
  assert.deepEqual([...failed], ['B']);
  const requests = h.calls.filter((call) => call.name === 'setMultiNotificationsChannelOverride');
  assert.deepEqual(
    requests.map(({ args }) => 'channelIds' in args && 'sync' in args && [args.channelIds, args.sync]),
    [
      [['A', 'C'], true],
      [['B'], false],
    ],
  );
});
