import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createThunkPatches } from '../slack/thunkPatches.ts';
import { NOTIFICATION_THUNKS, setupNotifications } from './notifications.ts';

function fixture() {
  const patches = createThunkPatches();
  const api = setupNotifications(patches.patch);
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

test('delivery is deferred to dispatch and sees transformed and original content', async () => {
  const { api, show } = fixture();
  let delivered = false;
  api.present((ctx) => {
    assert.equal(ctx.originalMessage?.text, 'original');
    assert.equal(ctx.message?.text, 'masked!');
    assert.equal(ctx.senderId, 'U1');
    assert.equal(ctx.teamId, 'T1');
    assert.equal(ctx.channelId, 'D1');
    return () => {
      delivered = true;
    };
  });
  api.transform(({ message }) => ({ ...message, text: 'masked' }));
  api.transform(({ message }) => ({ ...message, text: message?.text + '!' }));
  const thunk = show({ message: { user: 'U1', text: 'original' }, teamId: 'T1', channel: { id: 'D1' } });
  assert.equal(delivered, false);
  await thunk();
  assert.equal(delivered, true);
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
