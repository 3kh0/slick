import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createThunkPatches } from '../slack/thunkPatches.ts';
import { NOTIFICATION_THUNKS, setupNotifications, type NotificationHost } from './notifications.ts';

function hooks() {
  const wrappers = new Map<string, (original: (...args: any[]) => any) => (...args: any[]) => any>();
  return {
    wrappers,
    hookExport: ((name, wrap) => {
      wrappers.set(name, wrap);
      return () => wrappers.delete(name);
    }) as NotificationHost['hookExport'],
  };
}

function fixture(host: Partial<NotificationHost> = {}) {
  const patches = createThunkPatches();
  const api = setupNotifications(patches.patch, { bridge: null, global: {}, ...hooks(), ...host });
  function creator(name: string) {
    return patches.wrapCreator(
      Object.assign(
        function (this: unknown, ...args: any[]) {
          return { receiver: this, args };
        },
        { meta: { name } },
      ),
    );
  }
  return { api, creator, show: creator('showNotification') };
}

test('filters see original messages and veto all later phases before Slack runs', async () => {
  const { api, show } = fixture();
  let calls = 0;
  api.present(() => {
    calls++;
    return undefined;
  });
  api.transform(() => {
    calls++;
    return { text: 'changed' };
  });
  const remove = api.filter((ctx) => ctx.message?.text !== 'blocked');
  const payload = { message: { text: 'blocked' } };
  await show(payload)();
  assert.equal(calls, 0);
  remove();
  const receiver = {};
  const result = show.call(receiver, payload, 42);
  assert.equal(result.receiver, receiver);
  assert.deepEqual(result.args, [{ message: { text: 'changed' } }, 42]);
  assert.equal(calls, 2);
  assert.equal(payload.message.text, 'blocked');
});

test('presenters see transformed and original content and silence only their own alert', async () => {
  const { hookExport, wrappers } = hooks();
  const { api, show } = fixture({ hookExport });
  api.present((ctx) => {
    assert.equal(ctx.originalMessage?.text, 'original');
    assert.equal(ctx.message?.text, 'masked!');
    assert.equal(ctx.senderId, 'U1');
    assert.equal(ctx.teamId, 'T1');
    assert.equal(ctx.channelId, 'D1');
    return { silent: true };
  });
  api.transform(({ message }) => ({ ...message, text: 'masked' }));
  api.transform(({ message }) => ({ ...message, text: message?.text + '!' }));
  const original = { user: 'U1', text: 'original', ts: '1.0' };
  const sent = show({ message: original, teamId: 'T1', modelObject: { id: 'D1' } }).args[0].message;
  assert.equal(sent.text, 'masked!');
  const canPlaySound = wrappers.get('canPlaySound')!(() => Promise.resolve(true));
  assert.equal(await canPlaySound({}, { message: sent }), false);
  assert.equal(await canPlaySound({}, { message: original }), true);
  assert.equal(await canPlaySound({}, {}), true);
});

test('desktop payloads are rewritten once for their own message and saved items match by channel', () => {
  let rewrite: ((options: Record<string, unknown>) => Record<string, unknown> | null) | undefined;
  const bridge = {
    loader: 'electron' as const,
    onNotify(fn: typeof rewrite) {
      rewrite = fn;
      return () => (rewrite = undefined);
    },
  };
  const { api, show, creator } = fixture({ bridge });
  assert.equal(api.canRewrite, true);
  const off = api.present((ctx) =>
    ctx.senderId === 'U1' ? { title: 'Slack', anonymous: true, silent: true } : undefined,
  );
  show({ message: { user: 'U1', ts: '1.0', channel: 'C1' } });
  show({ message: { user: 'U2', ts: '2.0', channel: 'C1' } });
  const banner = {
    title: 'New message in #news',
    authorName: 'Kay',
    avatarImage: 'https://avatars/kay',
    imageUri: 'https://files/secret',
    channelName: 'news',
    groupTitle: 'news',
    msg: '1.0',
    channel: 'C1',
    sound: 'b2',
  };
  assert.deepEqual(rewrite!({ ...banner, msg: '2.0' }), { ...banner, msg: '2.0' });
  const expected: Record<string, unknown> = {
    ...banner,
    title: 'Slack',
    authorName: '',
    subtitle: '',
    channelName: '',
    groupTitle: '',
    silent: true,
    sound: 'none',
  };
  delete expected.avatarImage;
  delete expected.imageUri;
  assert.deepEqual(rewrite!(banner), expected);
  assert.deepEqual(rewrite!(banner), banner);
  creator('showSavedItemNotification')({ message: { user: 'U1', ts: '3.0' }, modelObject: { id: 'C2' } });
  const reminder = { msg: 'saved-item', channel: 'C2', title: 'Reminder due' };
  assert.deepEqual(rewrite!(reminder), reminder);
  assert.equal(rewrite!({ ...reminder, launchUri: 'slack://saved-for-later?team=T1' })?.sound, 'none');
  off();
  assert.equal(rewrite, undefined);
});

test('browser banners are rewritten by tag and the global is restored', () => {
  class Notification {
    static permission = 'granted';
    title: string;
    options?: Record<string, unknown>;
    constructor(title: string, options?: Record<string, unknown>) {
      this.title = title;
      this.options = options;
    }
  }
  const global: { Notification?: unknown } = { Notification };
  const { api, show } = fixture({ global });
  const off = api.present(() => ({ title: 'Slack', body: 'New message', silent: true }));
  assert.equal(api.canRewrite, true);
  show({ message: { user: 'U1', ts: '1.0', text: 'secret' } });
  const Patched = global.Notification as typeof Notification;
  assert.equal(Patched.permission, 'granted');
  const other = new Patched('New message from Kay', { body: 'hi', tag: 'tag_2.0' });
  assert.deepEqual([other.title, other.options], ['New message from Kay', { body: 'hi', tag: 'tag_2.0' }]);
  const notice = new Patched('New message from Kay', { body: 'secret', tag: 'tag_1.0' });
  assert.ok(notice instanceof Notification);
  assert.deepEqual([notice.title, notice.options], ['Slack', { body: 'New message', tag: 'tag_1.0', silent: true }]);
  off();
  assert.equal(global.Notification, Notification);
});

test('reminders find their message in the store without passing it to Slack', () => {
  let rewrite: ((options: Record<string, unknown>) => Record<string, unknown> | null) | undefined;
  const bridge = {
    loader: 'electron' as const,
    onNotify(fn: typeof rewrite) {
      rewrite = fn;
      return () => (rewrite = undefined);
    },
  };
  const messages = Object.create({ C2: { '3.0': { user: 'U1', ts: '3.0', text: 'secret' } } });
  const { api, creator } = fixture({ bridge, getState: () => ({ messages }) });
  const reminder = creator('showSavedItemNotification');
  const seen: unknown[] = [];
  api.filter((ctx) => {
    seen.push([ctx.senderId, ctx.channelId, ctx.message?.text]);
    return ctx.senderId !== 'U9';
  });
  api.transform(({ message }) => ({ ...message, text: 'masked' }));
  api.present(() => ({ body: 'New message', silent: true }));
  const payload = { savedItem: { itemType: 'message', itemId: 'C2', ts: '3.0' } };
  assert.deepEqual(reminder(payload).args, [payload]);
  assert.deepEqual(seen, [['U1', 'C2', 'secret']]);
  const banner = { title: 'Reminder due', content: 'secret', body: 'secret', msg: 'C2-3.0', channel: 'C2' };
  assert.deepEqual(rewrite!(banner), {
    ...banner,
    content: 'New message',
    body: 'New message',
    silent: true,
    sound: 'none',
  });
  assert.deepEqual(rewrite!(banner), banner);
  const file = { savedItem: { itemType: 'file', itemId: 'F1', ts: '3.0' } };
  assert.deepEqual(reminder(file).args, [file]);
  assert.deepEqual(seen.at(-1), [undefined, undefined, undefined]);
});

test('browser reminders are rewritten by their saved-item tag', () => {
  class Notification {
    title: string;
    options?: Record<string, unknown>;
    constructor(title: string, options?: Record<string, unknown>) {
      this.title = title;
      this.options = options;
    }
  }
  const global: { Notification?: unknown } = { Notification };
  const messages = { C2: { '3.0': { user: 'U1', ts: '3.0', text: 'secret' } } };
  const { api, creator } = fixture({ global, getState: () => ({ messages }) });
  api.present(() => ({ title: 'Slack', body: 'New message' }));
  creator('showSavedItemNotification')({ savedItem: { itemType: 'message', itemId: 'C2', ts: '3.0' } });
  const Patched = global.Notification as typeof Notification;
  const other = new Patched('Reminder due', { body: 'other', tag: 'saved-for-later_C2-4.0_99' });
  assert.equal(other.options?.body, 'other');
  const notice = new Patched('Reminder due', { body: 'secret', tag: 'saved-for-later_C2-3.0_99' });
  assert.deepEqual([notice.title, notice.options?.body], ['Slack', 'New message']);
});

test('desktop hosts without the notify bridge report that banners cannot be rewritten', () => {
  const { api } = fixture({ bridge: { loader: 'electron' } });
  assert.equal(api.canRewrite, false);
  api.present(() => ({ silent: true }));
});

test('break filters cover every known notification and sound and clean up cached creators', async () => {
  const { api, creator } = fixture();
  let active = false;
  const off = api.filter(() => !active);
  const creators = NOTIFICATION_THUNKS.map(creator);
  const args = { unrelated: true };
  for (const fn of creators) assert.equal(fn(args).args[0], args);
  active = true;
  for (const fn of creators) assert.equal(await fn()(), undefined);
  assert.deepEqual(creator('sendMessage')().args, []);
  off();
  off();
  for (const fn of creators) assert.deepEqual(fn().args, []);
});

test('message filters can exempt calls and unrelated notifications', async () => {
  const { api, creator } = fixture();
  api.filter((ctx) => ctx.isCall || ctx.name !== 'showSavedItemNotification' || ctx.senderId !== 'B1');
  const saved = creator('showSavedItemNotification');
  const payload = { message: { bot_id: 'B1' } };
  await saved(payload)();
  const call = { ...payload, options: { is_call_notification: true } };
  assert.equal(saved(call).args[0], call);
  assert.equal(creator('showHuddleNotification')(payload).args[0], payload);
});

test('sound replacements refresh on replay and are restored on cleanup', async (t) => {
  class Audio {
    src = 'https://a.slack-edge.com/sounds/boop.mp3';
    play() {
      return Promise.resolve(this.src);
    }
  }
  const original = Audio.prototype.play;
  const { api } = fixture();
  Object.assign(globalThis, { HTMLMediaElement: Audio, location: new URL('https://app.slack.com/') });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'HTMLMediaElement');
    Reflect.deleteProperty(globalThis, 'location');
  });
  const audio = new Audio();
  const source = audio.src;
  let url = 'blob:first';
  const remove = api.sound(() => url);
  assert.equal(await audio.play(), url);
  url = 'blob:second';
  assert.equal(await audio.play(), url);
  remove();
  assert.equal(audio.src, source);
  assert.equal(Audio.prototype.play, original);
});
