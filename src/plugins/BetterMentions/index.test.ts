import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { matches, mentions, outOfOffice, promptFor, resolveNotice, type Notice } from './mentions.ts';
import type { SlackMessage, SlickAPI } from '$slick';

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { default: BetterMentions } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

const user = (id: string) => ({ type: 'user', user_id: id });
const group = { type: 'usergroup', usergroup_id: 'S1' };
const blocks = (...elements: object[]) => [{ type: 'rich_text', elements: [{ type: 'rich_text_section', elements }] }];
const message = { channel: 'C1', user: 'U1', ts: '1700000000.000001', blocks: blocks(user('U2'), group) };
const prompt = {
  channel: 'C1',
  ts: '1700000000.000002',
  user: 'USLACKBOT',
  is_ephemeral: true,
  subtype: 'bot_message',
  blocks: blocks(user('U2'), user('U3')),
  attachments: [
    {
      callback_id: 'ephusergroupmentions_S1_1700000000000001_0',
      id: '1',
      actions: [
        { id: '1', name: 'invite' },
        { id: '2', name: 'notify' },
      ],
    },
  ],
};
const reply = {
  channel: 'C1',
  ts: '1700000001.000001',
  user: 'USLACKBOT',
  text: '<@U3> is out of office',
  is_ephemeral: true,
  subtype: 'ooo_auto_reply',
};

function fixture() {
  const signal = new AbortController();
  const calls: unknown[] = [];
  const state = {
    userGroups: { S1: { users: ['U1'], user_count: 4 } },
    membership: {
      C1: {
        U2: { isKnown: true, isMember: false },
        U3: { isKnown: true, isMember: false },
        U4: { isKnown: false, isMember: false },
      },
    },
  };
  let confirm = false;
  let emit!: (msg: SlackMessage) => void;
  let invite: unknown = { ok: true };
  const alerts: any[] = [];
  const channel = { is_private: false, name: 'testing' };
  const patches = new Map<string, (original: string) => (props: object) => any>();
  const api = {
    signal: signal.signal,
    setStyle() {},
    react: { createContext: () => ({ Provider: 'NoticeProvider' }) },
    patchComponent(name: string, patch: (original: string) => (props: object) => any) {
      patches.set(name, patch);
    },
    rtm: { on: (_type: string, listener: typeof emit) => (emit = listener) },
    modal: { confirm: () => confirm, alert: (options: object) => alerts.push(options) },
    log() {},
    userAPI: async (method: string, args: object) => {
      calls.push([method, args]);
      if (invite instanceof Error) throw invite;
      return invite;
    },
    channels: { getCachedChannel: () => channel },
    messages: { getRawMessage: () => prompt },
    members: {
      getCurrentMemberId: () => 'U1',
      getMember: (id: string) => ({
        id,
        name: id,
        profile:
          id === 'U3'
            ? {
                status_text_canonical: 'Out of office',
                ooo_message: JSON.stringify(blocks({ type: 'text', text: 'Away' })),
              }
            : {},
      }),
    },
    redux: {
      getRawState: () => state,
      dispatchThunk: (name: string, args: any) => {
        if (name === 'fetchAndUpsertUserGroupMembers')
          return args.cursor ? { users: ['U3', 'U4'] } : { users: ['U1', 'U2'], nextCursor: 'page2' };
        if (name === 'getChannelMembershipInfoForUsers') return;
        calls.push([name, args]);
      },
    },
  } as unknown as SlickAPI;
  const plugin = new BetterMentions(api, {});
  plugin.start();
  return {
    plugin,
    render: (name: string, props: object) => patches.get(name)!(name)(props),
    api,
    signal,
    channel,
    calls,
    alerts,
    approve(result: unknown = { ok: true }) {
      confirm = true;
      invite = result;
    },
    async send(msg: SlackMessage = message) {
      emit(msg);
      await new Promise((resolve) => setImmediate(resolve));
    },
    notice: (): Notice => plugin.notices.get('C1:' + message.ts),
  };
}

test('removes matched rows from the channel list and puts the card inside the sending message', async (t) => {
  const f = fixture();
  const prev = (globalThis as any).React;
  let context: Notice | undefined;
  (globalThis as any).React = {
    createElement: (type: string, props: object, ...children: unknown[]) => ({ type, props, children }),
    useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
    useMemo: (read: () => unknown) => read(),
    useEffect: () => {},
    useContext: () => context,
  };
  t.after(() => {
    (globalThis as any).React = prev;
  });
  const timestamps = [message.ts, prompt.ts, reply.ts, '1700000003.000000'];
  const list = (channelId: string) => f.render('BaseMessageList', { channelId, timestamps }).props.timestamps;
  await f.send();
  assert.equal(list('C1'), timestamps);
  f.plugin.observe(prompt);
  f.plugin.observe(reply);
  assert.deepEqual(list('C1'), [message.ts, timestamps[3]]);
  assert.equal(list('C2'), timestamps);
  assert.equal(f.render('Blocks', { msg: message }).type, 'Blocks');
  for (const row of ['MessageWrapper', 'ThreadRootGeneric', 'ThreadReplyGeneric']) {
    const wrapper = f.render(row, { msg: message });
    assert.equal(wrapper.children.length, 1);
    context = wrapper.props.value;
    assert.equal(f.render('Blocks', { msg: reply }).type, 'Blocks');
    const body = f.render('Blocks', { msg: message });
    assert.equal(body.children[0].type, 'Blocks');
    assert.equal(body.children[1].props.notice, f.notice());
  }
  f.render('Blocks', { msg: message }).children[1].props.dismiss();
  assert.equal(f.render('MessageWrapper', { msg: message }).props.value, undefined);
  assert.deepEqual(list('C1'), [message.ts, timestamps[3]]);
  f.plugin.stop();
  assert.equal(list('C1'), timestamps);
});

test('resolves paginated groups, deduplicates people and ignores unknown membership', async () => {
  const f = fixture();
  const notice = await resolveNotice(f.api, message);
  assert.deepEqual(
    notice?.missing.map((p) => p.id),
    ['U2', 'U3'],
  );
  assert.deepEqual(
    notice?.away.map((p) => [p.id, p.reply]),
    [['U3', blocks({ type: 'text', text: 'Away' })]],
  );
  assert.equal(await resolveNotice(f.api, { ...message, user: 'U4' }), undefined);
  assert.equal(await resolveNotice(f.api, { ...message, is_pending: true }), undefined);
  assert.equal(await resolveNotice(f.api, { ...message, blocks: blocks(user('U1')) }), undefined);
});

test('only counts actual mentions, including lists but not quoted text or code', () => {
  const result = mentions(
    blocks(
      { type: 'rich_text_list', elements: blocks(user('U1')) },
      { type: 'rich_text_quote', elements: [user('U2')] },
      { type: 'rich_text_preformatted', elements: [group] },
    ),
  );
  assert.deepEqual([...result.users], ['U1']);
  assert.equal(result.groups.size, 0);
  assert.equal(outOfOffice({ status_text_canonical: 'Out of office', status_expiration: 10 }, 11), false);
  assert.equal(outOfOffice({ status_text_canonical: 'Out of office', status_expiration: 0 }, 11), true);
});

test('matches only related ephemeral notices in the right channel and thread', async () => {
  const f = fixture();
  const n = await resolveNotice(f.api, { ...message, thread_ts: '123' });
  const p = promptFor({ ...prompt, thread_ts: '123' })!;
  assert.ok(n);
  assert.ok(matches(n, p));
  assert.ok(!matches(n, { ...p, channel: 'C2' }));
  assert.ok(!matches(n, { ...p, thread: undefined }));
  assert.ok(!matches(n, { ...p, callback: 'ephusergroupmentions_S1_1700000000000000_0' }));
  assert.ok(!matches(n, { ...p, callback: undefined, users: ['U9'] }));
  assert.equal(promptFor({ ...prompt, is_ephemeral: false }), undefined);
  assert.equal(promptFor({ ...prompt, user: 'U3' }), undefined);
  assert.equal(promptFor({ ...prompt, attachments: [{ callback_id: 'unrelated' }] }), undefined);
});

test('hides an OOO reply only once a card lists that person', async () => {
  const f = fixture();
  const threaded = { ...reply, ts: '1700000099.000001', thread_ts: message.ts };
  const others = [
    { ...reply, ts: '1700000002.000001', text: '<@U3> and <@U9> are out of office' },
    { ...reply, ts: '1700000005.000001', text: '' },
    { ...reply, ts: '1700000003.000001', channel: 'C2' },
    { ...reply, ts: '1700000004.000001', thread_ts: '123' },
    { ...reply, ts: '1600000000.000001' },
  ];
  for (const msg of [reply, threaded, ...others]) f.plugin.observe(msg);
  assert.equal(f.plugin.hidden.size, 0);
  await f.send();
  assert.deepEqual([...f.plugin.hidden], ['C1:' + reply.ts, 'C1:' + threaded.ts]);
  assert.equal(f.plugin.replies.size, others.length);
  assert.equal(promptFor({ ...prompt, subtype: 'ooo_auto_reply' }), undefined);
});

test('a missing profile does not drop other members from the card', async () => {
  const f = fixture();
  const getMember = f.api.members.getMember;
  f.api.members.getMember = async (id) => {
    if (id === 'U2') throw new Error('Unavailable');
    return getMember(id);
  };
  const notice = await resolveNotice(f.api, message);
  assert.deepEqual(
    notice?.away.map((p) => p.id),
    ['U3'],
  );
  assert.deepEqual(
    notice?.missing.map((p) => p.id),
    ['U3'],
  );
});

test('own messages of any kind create a single session card even if prompts arrive first', async () => {
  const f = fixture();
  f.plugin.observe(prompt);
  await f.send({ ...message, user: 'U4' });
  await f.send({ channel: 'C1', ts: message.ts, subtype: 'message_changed', message });
  assert.equal(f.notice(), undefined);
  assert.equal(f.plugin.hidden.size, 0);
  await f.send({ ...message, files: [{ id: 'F1' }] });
  f.plugin.observe(reply);
  await f.send();
  assert.equal(f.plugin.notices.size, 1);
  assert.equal(f.plugin.hidden.size, 2);
  f.plugin.stop();
  assert.equal(f.plugin.notices.size, 0);
  assert.equal(f.plugin.hidden.size, 0);
  assert.equal(f.plugin.replies.size, 0);
});

test('a partly failed invite keeps only the people Slack refused', async (t) => {
  const prev = (globalThis as any).React;
  (globalThis as any).React = { createElement: () => null };
  t.after(() => {
    (globalThis as any).React = prev;
  });
  const run = async (result: unknown) => {
    const f = fixture();
    await f.send();
    f.plugin.observe(prompt);
    f.approve(result);
    await f.plugin.act(f.notice(), f.notice().missing);
    return { left: f.notice().missing.map((p) => p.id), added: f.notice().added, alerts: f.alerts.length };
  };
  const errors = [
    { user: 'U2', error: 'already_in_channel' },
    { user: 'U3', error: 'cant_invite' },
  ];
  const partial = { left: ['U3'], added: 1, alerts: 1 };
  assert.deepEqual(await run({ ok: true, errors }), partial);
  assert.deepEqual(await run(new Error('failed', { cause: { ok: false, errors } })), partial);
  const unknown = { left: ['U2', 'U3'], added: undefined, alerts: 1 };
  assert.deepEqual(await run({ ok: true, errors: [{ error: 'org_user_not_in_team' }] }), unknown);
  assert.deepEqual(await run(new Error('offline')), unknown);
});

test('individual and bulk invites and notify require confirmation and the matching Slack controls', async (t) => {
  const prev = (globalThis as any).React;
  (globalThis as any).React = { createElement: () => null };
  t.after(() => {
    (globalThis as any).React = prev;
  });
  const f = fixture();
  await f.send();
  f.plugin.observe(prompt);
  await f.plugin.act(f.notice(), f.notice().missing);
  await f.plugin.act(f.notice());
  assert.deepEqual(f.calls, []);
  f.approve();
  f.channel.is_private = true;
  await f.plugin.act(f.notice());
  assert.deepEqual(f.calls, []);
  await f.plugin.act(f.notice(), [f.notice().missing[0]]);
  assert.deepEqual(f.calls, [['conversations.invite', { channel: 'C1', users: 'U2', force: 'true' }]]);
  assert.deepEqual(
    f.notice().missing.map((p) => p.id),
    ['U3'],
  );
  f.channel.is_private = false;
  await f.plugin.act(f.notice());
  assert.equal(f.calls.length, 1);
  const g = fixture();
  await g.send();
  g.approve();
  g.plugin.observe({ ...prompt, attachments: [] });
  await g.plugin.act(g.notice(), g.notice().missing);
  assert.deepEqual(g.calls, []);
  const h = fixture();
  h.approve();
  await h.send();
  h.plugin.observe(prompt);
  await h.plugin.act(h.notice());
  assert.deepEqual(h.calls, [
    [
      'triggerAttachmentAction',
      { channelId: 'C1', messageTs: prompt.ts, attachmentId: '1', actionId: '2', name: 'notify' },
    ],
  ]);
  await h.plugin.act(h.notice(), h.notice().missing);
  assert.deepEqual(h.calls[1], ['conversations.invite', { channel: 'C1', users: 'U2,U3', force: 'true' }]);
});
