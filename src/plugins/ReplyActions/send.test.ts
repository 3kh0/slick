import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { SlickAPI } from '$slick';
import { currentView, nextUnread, runActions, type SendContext } from './actions.ts';
import { defaultRule, emptyRule, type Rule } from './rules.ts';
import { confirmedTs, SendHooks } from './send.ts';

const channelId = 'C1',
  threadTs = '1700000000.000001',
  ts = '1700000000.000002';
const origin = { channelId, threadTs, windowId: 'main' };
const link = 'https://example.slack.com/archives/C1/p1700000000000002';
const sent = { ok: true, ts, channel: channelId, message: { user: 'U1', ts, thread_ts: threadTs } };
const todo: Rule = { ...emptyRule, list: 'todo' };

function fixture() {
  const state = {
    window: { main: { activeTab: 'home' } },
    view: Object.create({ 'v2::main::home::secondary': { params: { threadId: channelId + '-' + threadTs } } }),
    messages: { C1: { [ts]: sent.message } },
  };
  const calls: [string, any][] = [];
  const notifications: string[] = [];
  const ctx: SendContext = {
    api: { isActive: () => true, redux: { getRawState: () => state } } as unknown as SlickAPI,
    origin,
    dispatch: async (name, options) => {
      calls.push([name, options]);
    },
    permalink: async () => link,
    stillHere: () => true,
    notify: (message) => notifications.push(message),
  };
  return { ctx, state, calls, notifications };
}

test('only confirmed new messages from the correct account and channel count', () => {
  assert.equal(confirmedTs(sent, origin, 'U1'), ts);
  assert.equal(confirmedTs({ file_msg_ts: ts }, origin), ts);
  for (const result of [
    undefined,
    {},
    { ts: threadTs },
    { ...sent, ok: false },
    { ...sent, channel: 'C2' },
    { ...sent, message: { user: 'U2' } },
    { ...sent, message: { thread_ts: 'wrong' } },
    { ...sent, message: { is_pending: true } },
  ]) {
    assert.equal(confirmedTs(result, origin, 'U1'), undefined);
  }
});

test('subscription uses the parent, copy and reminder use the new message, then the matching pane closes', async () => {
  const { ctx, calls } = fixture();
  await runActions({ ...defaultRule, unfollow: true, copy: true, list: 'todo', reminder: '1h' }, ts, '', ctx);
  assert.deepEqual(
    calls.map(([name]) => name),
    ['copyLink', 'updateThreadSubscription', 'addTodoMessage', 'closeFlexpane'],
  );
  assert.deepEqual(calls[0][1], { channelId, ts });
  assert.equal(calls[1][1].ts, threadTs);
  assert.equal(calls[1][1].subscribed, false);
  assert.equal(calls[2][1].messageTs, ts);
  assert.ok(calls[2][1].dateDue > Date.now() / 1000);
});

test('Saved targets just the sent message without creating a to-do', async () => {
  const { ctx, calls } = fixture();
  await runActions({ ...emptyRule, list: 'saved' }, ts, '', ctx);
  assert.deepEqual(calls, [['addSavedMessage', { channelId, messageTs: ts }]]);
});

test('saving waits for the confirmed message instead of writing over a placeholder', async () => {
  const { ctx, state, calls } = fixture();
  let notify: (() => void) | undefined;
  const store = {
    getState: () => state,
    dispatch: () => {},
    subscribe: (listener: () => void) => {
      notify = listener;
      return () => {
        notify = undefined;
      };
    },
  };
  ctx.api.redux.getStore = () => store;
  Reflect.deleteProperty(state.messages.C1, ts);
  const saving = runActions({ ...emptyRule, list: 'saved' }, ts, '', ctx);
  assert.ok(notify);
  Object.assign(state.messages.C1, { [ts]: { isUnknown: true } });
  notify();
  await setImmediate();
  assert.deepEqual(calls, []);
  state.messages.C1[ts] = sent.message;
  notify();
  await saving;
  assert.equal(notify, undefined);
  assert.deepEqual(calls, [['addSavedMessage', { channelId, messageTs: ts }]]);
});

test('skipping an ambiguous time preserves the to-do and custom opens Slack’s picker', async () => {
  const { ctx, calls, notifications } = fixture();
  await runActions({ ...todo, reminder: 'text' }, ts, 'soon', ctx);
  assert.deepEqual(calls, [['addTodoMessage', { channelId, messageTs: ts, dateDue: undefined }]]);
  assert.equal(notifications.length, 1);
  await runActions({ ...todo, reminder: 'custom' }, ts, '', ctx);
  assert.deepEqual(calls.at(-1), ['openLaterCustomModal', { isMsgContext: true, channelId, ts }]);
});

test('next unread only considers replies in this channel and ignores reactions and the current thread', async () => {
  const activity = { channelId, type: 'thread_v2' };
  assert.equal(
    nextUnread(
      [
        { ...activity, threadTs },
        { ...activity, threadTs: '1', type: 'message_reaction' },
        { ...activity, threadTs: '2', channelId: 'C2' },
        { ...activity, threadTs: '3', isUnread: false },
        { ...activity, threadTs: '5' },
        { ...activity, threadTs: '4' },
      ],
      origin,
    ),
    '4',
  );
  const { ctx, state, calls } = fixture();
  await runActions({ ...emptyRule, navigation: 'next' }, ts, '', ctx);
  assert.equal(calls.at(-1)?.[0], 'closeFlexpane');
  assert.equal(currentView(state, origin), 'secondary');
  assert.equal(currentView(state, { ...origin, threadTs: 'elsewhere' }), undefined);
});

test('navigation cannot follow the user into another view and failures do not drop other actions', async () => {
  const { ctx, calls, notifications } = fixture();
  const dispatch = ctx.dispatch;
  ctx.dispatch = async (name, args) => {
    if (name === 'addSavedMessage') throw new Error();
    return dispatch(name, args);
  };
  ctx.stillHere = () => false;
  await runActions({ ...defaultRule, unfollow: true, list: 'saved' }, ts, '', ctx);
  assert.deepEqual(
    calls.map(([name]) => name),
    ['updateThreadSubscription'],
  );
  assert.equal(notifications.length, 1);
});

test('paste reaches the composer even if a shortcut was saved on another keyboard layout', () => {
  const input = {
    getInputRef: () => ({ container: { contains: () => true } }),
    isSendingDisabled: () => false,
    cancelPendingDraftUpdates: () => assert.fail('Paste must not cancel draft updates'),
    sendOrConfirmScheduledSend: () => assert.fail('Paste must not send'),
    props: { ...origin, wasRecentlyOnline: true, sendMessage: () => {} },
  };
  const api = {
    getFiberFromNode: () => ({ stateNode: input }),
    channels: { getCachedChannel: () => ({}) },
  } as unknown as SlickAPI;
  for (const mac of [true, false]) {
    const rules = ['V', 'J'].map((key) => ({ ...defaultRule, key: (mac ? 'Meta+' : 'Ctrl+') + key }));
    const hooks = new SendHooks(
      api,
      () => rules,
      mac,
      () => {},
    );
    const doc = new EventTarget();
    Object.assign(doc, { closest: () => doc });
    hooks.listen(doc as Document);
    for (const code of ['KeyV', 'KeyJ']) {
      const event = Object.assign(new Event('keydown', { cancelable: true }), {
        key: 'v',
        code,
        metaKey: mac,
        ctrlKey: !mac,
        getModifierState: () => false,
      });
      assert.equal(doc.dispatchEvent(event), true);
    }
  }
});

test('a shortcut survives async checks, waits for success and never leaks into the next send', async (t) => {
  const { ctx, calls } = fixture();
  let patch: any, keydown: any;
  const scope = new AbortController();
  const rules: Rule[] = [defaultRule, { ...emptyRule, list: 'saved' }];
  const editor = { parentElement: {} };
  const input = {
    getInputRef: () => ({ container: { contains: () => true } }),
    isSendingDisabled: () => false,
    cancelPendingDraftUpdates: () => {},
    sendOrConfirmScheduledSend: (send: any, options: any) => send(options),
    props: {
      ...origin,
      wasRecentlyOnline: true,
      sendMessage: async (options: any) => {
        await Promise.resolve();
        hooks.send(submit, options);
      },
    },
  };
  const api = {
    ...ctx.api,
    signal: scope.signal,
    getFiberFromNode: (el: any) => (el === editor ? null : { stateNode: input }),
    channels: { getCachedChannel: () => ({}) },
    members: { getCurrentMemberId: () => 'U1' },
    redux: {
      ...ctx.api.redux,
      patchThunk: (name: string, wrapper: any) => {
        assert.equal(name, 'prepareAndSendMessage');
        patch = wrapper;
      },
      waitForThunkCreator: async (name: string) => (args: any) => [name, args],
    },
  } as unknown as SlickAPI;
  const hooks = new SendHooks(api, () => rules, true, ctx.notify);
  hooks.install();
  hooks.listen({
    addEventListener: (_: string, listener: any) => {
      keydown = listener;
    },
  } as Document);
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { href: 'https://app.slack.com/client/T1/C1' },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'location');
  });
  const pending = Promise.withResolvers<typeof sent>();
  const submit = () =>
    patch(() => () => pending.promise)({ channelId, replyToTs: threadTs, onSendCommitted: () => {} })((action: any) =>
      calls.push(action),
    );
  const event = {
    getModifierState: () => false,
    code: 'Enter',
    metaKey: true,
    altKey: true,
    target: { closest: () => editor },
    preventDefault: () => {},
    stopImmediatePropagation: () => {},
  };
  keydown(event);
  await setImmediate();
  assert.equal(calls.length, 0);
  pending.resolve(sent);
  await setImmediate();
  assert.deepEqual(
    calls.map(([name]) => name),
    ['closeFlexpane'],
  );
  await submit();
  await setImmediate();
  assert.deepEqual(
    calls.map(([name]) => name),
    ['closeFlexpane', 'addSavedMessage'],
  );
});
