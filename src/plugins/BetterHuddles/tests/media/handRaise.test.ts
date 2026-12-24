import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createHandRaiseControls,
  decodeAwarenessMessages,
  encodeAwarenessMessage,
  type AwarenessMessage,
} from '../../media/handRaise.ts';

type AudioVideo = Parameters<typeof createHandRaiseControls>[0];
type Message = Parameters<Parameters<AudioVideo['realtimeSubscribeToReceiveDataMessage']>[1]>[0];
const TOPIC = 'awareness-sync-channel';
const broadcast = (
  payloads: AwarenessMessage['payloads'] = [{ fieldName: 'stickyEmoji', fieldValue: 'raised_hand' }],
): AwarenessMessage => ({
  kind: 'broadcast',
  roomId: 'R123',
  userId: 'U123',
  payloads,
});

function harness() {
  let receive: (message: Message) => void = () => {};
  const sent: { topic: string; data: Uint8Array; lifetime?: number }[] = [];
  const changes: Set<string>[] = [];
  const updates: Map<string, string>[] = [];
  const unsubscribed: string[] = [];
  let fail = false;
  const audioVideo: AudioVideo = {
    realtimeSubscribeToReceiveDataMessage(topic, callback) {
      assert.equal(topic, TOPIC);
      receive = callback;
    },
    realtimeUnsubscribeFromReceiveDataMessage(topic) {
      unsubscribed.push(topic);
    },
    realtimeSendDataMessage(topic, data, lifetime) {
      if (fail) throw new Error('Send failed');
      assert.ok(data instanceof Uint8Array);
      sent.push({ topic, data, lifetime });
    },
  };
  const controls = createHandRaiseControls(audioVideo, {
    roomId: 'R123',
    localUserId: 'U999',
    localAttendeeId: 'local',
    onStickersChanged: (stickers) => {
      changes.push(new Set(stickers.keys()));
      updates.push(stickers);
    },
  });
  return {
    controls,
    sent,
    changes,
    updates,
    unsubscribed,
    failSend(value: boolean) {
      fail = value;
    },
    receive(event = broadcast(), overrides: Partial<Message> = {}) {
      receive({
        timestampMs: Date.now(),
        topic: TOPIC,
        data: encodeAwarenessMessage(event),
        senderAttendeeId: 'a1',
        senderExternalUserId: 'T123-U123',
        throttled: false,
        text: () => '',
        json: () => ({}),
        ...overrides,
      });
    },
  };
}

describe('awareness protobuf', () => {
  it('matches a hand-written native PeerMessage fixture and includes an optional timestamp', () => {
    const fixture = Uint8Array.from([
      90,
      40,
      10,
      4,
      82,
      49,
      50,
      51,
      18,
      4,
      85,
      49,
      50,
      51,
      26,
      26,
      10,
      11,
      ...new TextEncoder().encode('stickyEmoji'),
      18,
      11,
      ...new TextEncoder().encode('raised_hand'),
    ]);
    assert.deepEqual(encodeAwarenessMessage(broadcast()), fixture);
    assert.deepEqual(decodeAwarenessMessages(fixture), [broadcast()]);
    const timestamped = broadcast([
      { fieldName: 'stickyEmoji', fieldValue: 'hand::skin-tone-4', fieldTimestampMs: 1_800_000_000_000 },
    ]);
    assert.deepEqual(decodeAwarenessMessages(encodeAwarenessMessage(timestamped)), [timestamped]);
    for (const kind of ['query', 'close'] as const) {
      const event = { ...broadcast([]), kind };
      assert.deepEqual(decodeAwarenessMessages(encodeAwarenessMessage(event)), [event]);
      assert.equal(encodeAwarenessMessage(event)[0], kind === 'query' ? 98 : 106);
    }
  });

  it('skips unknown varint, fixed64, bytes, and fixed32 fields at every nesting level', () => {
    const unknown = [32, 255, 1, 41, 0, 0, 0, 0, 0, 0, 0, 0, 50, 2, 1, 2, 61, 0, 0, 0, 0];
    const original = encodeAwarenessMessage(broadcast());
    const nested = Uint8Array.from([90, original[1] + unknown.length, ...original.slice(2), ...unknown, ...unknown]);
    assert.deepEqual(decodeAwarenessMessages(nested), [broadcast()]);
  });

  it('ignores malformed, truncated, oversized and invalid UTF-8 messages', () => {
    const valid = encodeAwarenessMessage(broadcast());
    for (let length = 1; length < valid.length; length++)
      assert.deepEqual(decodeAwarenessMessages(valid.slice(0, length)), []);
    for (const bytes of [
      [0],
      [11],
      [90, 255],
      [90, 2, 10, 255],
      [90, 3, 10, 1, 255],
      [128, 128, 128, 128, 128, 128, 128, 128, 128, 2],
    ]) {
      assert.deepEqual(decodeAwarenessMessages(Uint8Array.from(bytes)), []);
    }
    assert.deepEqual(decodeAwarenessMessages(new Uint8Array(16_385)), []);
    assert.throws(() => encodeAwarenessMessage(broadcast([{ fieldName: 'x', fieldValue: 'x'.repeat(20_000) }])));
    assert.throws(() => encodeAwarenessMessage(broadcast([{ fieldName: 'x', fieldValue: 'y', fieldTimestampMs: -1 }])));
  });
});

describe('createHandRaiseControls', () => {
  it('subscribes without sending, starts once, sends native query and lower, and closes once', (t) => {
    const h = harness();
    t.after(() => h.controls.stop());
    assert.equal(h.sent.length, 0);
    h.controls.setSticker('raised_hand');
    assert.equal(h.sent.length, 0);
    h.controls.start();
    h.controls.start();
    assert.deepEqual(
      h.sent.map((entry) => decodeAwarenessMessages(entry.data)[0].kind),
      ['query', 'broadcast'],
    );
    assert.ok(h.sent.every((entry) => entry.topic === TOPIC && entry.lifetime === undefined));
    assert.deepEqual(decodeAwarenessMessages(h.sent[1].data)[0].payloads, []);
    h.controls.stop();
    h.controls.stop();
    h.controls.start();
    h.controls.setSticker('raised_hand');
    assert.deepEqual(h.unsubscribed, [TOPIC]);
    assert.equal(h.sent.length, 3);
    assert.equal(decodeAwarenessMessages(h.sent[2].data)[0].kind, 'close');
  });

  it('sends before local updates and preserves state if either raise or lower fails', (t) => {
    const h = harness();
    t.after(() => h.controls.stop());
    h.controls.start();
    h.failSend(true);
    assert.throws(() => h.controls.setSticker('raised_hand'), /Send failed/);
    assert.equal(h.changes.length, 0);
    h.failSend(false);
    h.controls.setSticker('raised_hand');
    assert.deepEqual(h.changes, [new Set(['local'])]);
    assert.equal(decodeAwarenessMessages(h.sent.at(-1)!.data)[0].payloads?.[0].fieldValue, 'raised_hand');
    h.failSend(true);
    assert.throws(() => h.controls.setSticker(null), /Send failed/);
    assert.equal(h.changes.length, 1);
    h.failSend(false);
    h.controls.setSticker(null);
    assert.deepEqual(h.changes.at(-1), new Set());
  });

  it('validates sender, room, throttle and echo, accepting native aliases and skin tones', (t) => {
    const h = harness();
    t.after(() => h.controls.stop());
    h.receive(broadcast(), { throttled: true });
    h.receive(broadcast(), { senderExternalUserId: 'U999' });
    h.receive(broadcast(), { senderExternalUserId: 'U456' });
    h.receive(broadcast(), { senderExternalUserId: 'guest' });
    h.receive({ ...broadcast(), roomId: 'R456' });
    h.receive(broadcast(), { data: new Uint8Array([90, 255]) });
    assert.equal(h.changes.length, 0);
    for (const value of ['raised_hand', 'raised_hand::skin-tone-2', 'hand', 'hand::skin-tone-6']) {
      h.receive(broadcast([{ fieldName: 'stickyEmoji', fieldValue: value }]));
    }
    assert.deepEqual(h.changes, [new Set(['a1'])]);
    h.receive(broadcast([{ fieldName: 'other', fieldValue: 'raised_hand' }]));
    assert.deepEqual(h.changes.at(-1), new Set());
  });

  it('keeps a separate sticker for a second device signed in as you', (t) => {
    const h = harness();
    t.after(() => h.controls.stop());
    h.controls.start();
    h.controls.setSticker('coffee');
    const sameAccount = { ...broadcast(), userId: 'U999' };
    h.receive(sameAccount, { senderExternalUserId: 'T123-U999', senderAttendeeId: 'local' });
    assert.equal(h.updates.length, 1);
    h.receive(sameAccount, { senderExternalUserId: 'T123-U999', senderAttendeeId: 'phone' });
    assert.deepEqual(
      [...h.updates.at(-1)!],
      [
        ['phone', 'raised_hand'],
        ['local', 'coffee'],
      ],
    );
    for (const value of ['+1', '-1', 'white_check_mark'] as const) {
      h.controls.setSticker(value);
      assert.equal(decodeAwarenessMessages(h.sent.at(-1)!.data)[0].payloads?.[0].fieldValue, value);
    }
    h.controls.setSticker(null);
    assert.deepEqual([...h.updates.at(-1)!], [['phone', 'raised_hand']]);
    h.controls.removeAttendee('phone');
    assert.equal(h.updates.at(-1)!.size, 0);
  });

  it('separates devices and removes only the closing, lowering or departed attendee', (t) => {
    const h = harness();
    t.after(() => h.controls.stop());
    h.receive();
    h.receive(broadcast(), { senderAttendeeId: 'a2' });
    h.receive({ ...broadcast(), kind: 'close' });
    assert.deepEqual(h.changes, [new Set(['a1']), new Set(['a1', 'a2']), new Set(['a2'])]);
    h.controls.removeAttendee('unknown');
    h.controls.removeAttendee('a2');
    assert.deepEqual(h.changes.at(-1), new Set());
    h.receive();
    h.receive(broadcast([]));
    assert.deepEqual(h.changes.at(-1), new Set());
  });

  it('refreshes every 30 seconds, expires at 60 seconds, and rate limits query replies', (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1_800_000_000_000 });
    const h = harness();
    t.after(() => h.controls.stop());
    h.receive({ ...broadcast(), kind: 'query' });
    assert.equal(h.sent.length, 0);
    h.controls.start();
    const query = { ...broadcast(), kind: 'query' as const };
    h.receive(query);
    h.receive(query);
    assert.equal(h.sent.length, 3);
    t.mock.timers.tick(499);
    h.receive(query);
    assert.equal(h.sent.length, 3);
    t.mock.timers.tick(1);
    h.receive(query);
    assert.equal(h.sent.length, 4);
    h.receive();
    t.mock.timers.tick(29_500);
    assert.equal(h.sent.length, 5);
    h.receive(broadcast(), { senderAttendeeId: 'a2' });
    t.mock.timers.tick(35_000);
    assert.deepEqual(h.changes.at(-1), new Set(['a2']));
    t.mock.timers.tick(25_000);
    assert.deepEqual(h.changes.at(-1), new Set());
    h.controls.stop();
    const count = h.sent.length;
    t.mock.timers.tick(120_000);
    h.receive();
    assert.equal(h.sent.length, count);
    assert.deepEqual(h.changes.at(-1), new Set());
  });

  it('keeps the raise timestamp stable across heartbeats and query replies', (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1_800_000_000_000 });
    const h = harness();
    t.after(() => h.controls.stop());
    h.controls.start();
    h.controls.setSticker('raised_hand');
    t.mock.timers.tick(30_000);
    h.receive({ ...broadcast(), kind: 'query' });
    const timestamps = h.sent
      .slice(2)
      .map((entry) => decodeAwarenessMessages(entry.data)[0].payloads?.[0].fieldTimestampMs);
    assert.deepEqual(timestamps, [1_800_000_000_000, 1_800_000_000_000, 1_800_000_000_000]);
    h.controls.setSticker(null);
    h.controls.setSticker('raised_hand');
    assert.equal(decodeAwarenessMessages(h.sent.at(-1)!.data)[0].payloads?.[0].fieldTimestampMs, 1_800_000_030_000);
  });

  it('cleans up even when close cannot be sent', (t) => {
    const h = harness();
    t.after(() => h.controls.stop());
    h.controls.start();
    h.controls.setSticker('raised_hand');
    h.failSend(true);
    assert.doesNotThrow(() => h.controls.stop());
    assert.deepEqual(h.unsubscribed, [TOPIC]);
    assert.deepEqual(h.changes.at(-1), new Set());
  });
});
