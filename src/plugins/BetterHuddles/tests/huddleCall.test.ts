// Join / leave / media scenarios, including token fallback, the failure notice and participants.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TranscriptResult } from '../captions.ts';
import { createHuddleCall } from '../huddleCall.ts';
import type { MediaCallbacks, MediaSession, MediaSessionOptions } from '../media/mediaSession.ts';
import { ShaderCompileError } from '../media/shaderSource.ts';
import type { VideoPlan } from '../media/videoEffects.ts';
import { DEFAULT_PREFERENCES, type CallPreferences } from '../preferences.ts';
import { SlackApiError, type TeamCredential } from '../slackApi.ts';

const TEAM: TeamCredential = { id: 'T1', token: 'xoxc-T1', url: 'https://t1.slack.com/', userId: 'U_ME' };
const JOINED = {
  call: { call_id: 'R123', free_willy: { meeting: { MeetingId: 'm' }, attendee: { AttendeeId: 'a1' } } },
};

interface FakeMedia extends MediaSession {
  inputs: string[];
  outputs: string[];
  muted: boolean[];
  camera: boolean[];
  plans: VideoPlan[];
  modes: string[];
  stopped: number;
}

function setup({
  joinResult = JSON.parse(JSON.stringify(JOINED)) as unknown,
  joinError,
  autoRejoin,
  onMeetingEnded,
  restarts,
  mediaError,
  micMissing = false,
  cameraError,
  leaveError,
  shaderError,
  startTranscriptionError,
  onTranscript,
  allowMute,
  onMutedBy,
  onKeyboardMute,
  onCameraFailed,
  onCaptionsChosen,
  roomInfo = () => ({ id: 'R123' }),
  images = [],
}: {
  onCameraFailed?: (error: unknown) => void;
  onCaptionsChosen?: (on: boolean) => void;
  roomInfo?: () => unknown;
  allowMute?: (id: string) => boolean;
  onMutedBy?: (id: string) => void;
  onKeyboardMute?: (muted: boolean) => void;
  images?: { id: string; url: string }[];
  autoRejoin?: () => boolean;
  onMeetingEnded?: () => void;
  restarts?: unknown[];
  joinResult?: unknown;
  joinError?: Error;
  mediaError?: Error;
  micMissing?: boolean;
  cameraError?: Error;
  leaveError?: Error;
  shaderError?: Error;
  startTranscriptionError?: Error;
  onTranscript?: (roomId: string, result: TranscriptResult) => void;
} = {}) {
  const saved: CallPreferences[] = [];
  const posts: { team: string; method: string; params: Record<string, unknown>; keepalive?: boolean }[] = [];
  const medias: FakeMedia[] = [];
  let callbacks: MediaCallbacks | undefined;
  let mediaOptions: MediaSessionOptions | undefined;
  let releaseMedia: (() => void) | undefined;
  const holdMedia = { enabled: false };
  const holdPost: { method: string; release?: () => void } = { method: '' };

  const call = createHuddleCall({
    autoRejoin,
    onMeetingEnded,
    allowMute,
    onMutedBy,
    onKeyboardMute,
    onCameraFailed,
    onCaptionsChosen,
    preferences: {
      ...DEFAULT_PREFERENCES,
      effects: [{ id: 'fx-mine', name: 'Mine', source: 'void mainImage(out vec4 c, in vec2 p) {}' }],
    },
    backgroundImages: () => images,
    savePreferences: (preferences) => void saved.push(preferences),
    onTranscript,
    teams: () => [TEAM],
    timeZone: () => 'Europe/London',
    join: (async (_teams: TeamCredential[], method: string, params: Record<string, unknown>) => {
      posts.push({ team: TEAM.id, method, params });
      if (method === 'screenhero.rooms.info') return { result: { room: roomInfo() }, team: TEAM };
      if (joinError) throw joinError;
      return { result: params.thread_ts && restarts ? restarts.shift() : joinResult, team: TEAM };
    }) as never,
    post: (async (
      team: TeamCredential,
      method: string,
      params: Record<string, unknown>,
      options?: { keepalive?: boolean },
    ) => {
      posts.push({ team: team.id, method, params, keepalive: options?.keepalive });
      if (method === holdPost.method) await new Promise<void>((resolve) => (holdPost.release = resolve));
      if (method === 'rooms.startTranscription' && startTranscriptionError) throw startTranscriptionError;
      if (leaveError) throw leaveError;
      return { ok: true };
    }) as never,
    createMedia: async (options) => {
      mediaOptions = options;
      callbacks = options.callbacks;
      if (mediaError) throw mediaError;
      if (micMissing) options.callbacks.onMicUnavailable('No microphone was found. Plug one in to talk.');
      if (holdMedia.enabled) await new Promise<void>((resolve) => (releaseMedia = resolve));
      const media: FakeMedia = {
        inputs: [],
        outputs: [],
        muted: [],
        camera: [],
        plans: [],
        modes: [],
        stopped: 0,
        setSticker: (value) => options.callbacks.onStickersChanged(new Map(value ? [['a1', value]] : [])),
        setMuted: (muted) => void media.muted.push(muted),
        setAudioInput: async (id) => {
          media.inputs.push(id);
          options.callbacks.onMicSelected(id);
        },
        setAudioOutput: async (id) => void media.outputs.push(id),
        setNoiseSuppression: async (mode) => void media.modes.push(mode),
        watchInputLevel: () => () => {},
        setCamera: async (enabled) => {
          if (cameraError) throw cameraError;
          media.camera.push(enabled);
        },
        setVideoPlan: async (plan) => {
          if (shaderError) throw shaderError;
          media.plans.push(plan);
        },
        setScreenShare: async () => {},
        bindTile: () => {},
        unbindTile: () => {},
        tileStream: () => null,
        setVideoDisplayHeight: () => {},
        stop: async () => void media.stopped++,
      };
      medias.push(media);
      return media;
    },
  });
  return {
    call,
    posts,
    medias,
    holdMedia,
    holdPost,
    saved,
    release: () => releaseMedia?.(),
    callbacks: () => callbacks!,
    mediaOptions: () => mediaOptions!,
  };
}

const ended = {
  id: 'R123',
  has_ended: true,
  channels: ['C1'],
  date_start: 1797031847,
  date_end: 1797118085,
  thread_root_ts: '1796945448.832659',
};
const replacement = { call: { ...JOINED.call, call_id: 'R456' } };

describe('huddleCall 24-hour limit', () => {
  for (const chimeFirst of [true, false]) {
    const first = chimeFirst ? 'Chime' : 'Slack';
    it('closes normally once with the setting off, even when ' + first + ' ends first', async () => {
      let dialogs = 0;
      const { call, callbacks, posts, medias } = setup({ onMeetingEnded: () => dialogs++ });
      await call.join('C1');
      if (chimeFirst) callbacks().onEnded('ended', true);
      await call.roomEnded(ended);
      callbacks().onEnded('ended', true);
      await call.roomEnded(ended);
      assert.equal(dialogs, 1);
      assert.equal(call.state.get().status, 'idle');
      assert.equal(medias[0].stopped, 1);
      assert.deepEqual(
        posts.map((x) => x.method),
        ['rooms.join'],
      );
    });

    it('restarts exactly once without an idle frame when ' + first + ' ends first', async (t) => {
      t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: ended.date_end * 1000 });
      let dialogs = 0;
      const { call, posts, medias, callbacks, mediaOptions } = setup({
        autoRejoin: () => true,
        onMeetingEnded: () => dialogs++,
        restarts: [replacement],
      });
      await call.join('C1', { multiDevice: true, cameraOn: true });
      const previous = callbacks();
      const seen = new Set<string>();
      call.state.subscribe(() => seen.add(call.state.get().status));
      if (chimeFirst) previous.onEnded('ended', true);
      const started = call.roomEnded({ ...ended, date_end: 0 });
      previous.onEnded('ended', true);
      assert.equal(call.state.get().rejoining, true);
      assert.equal(call.state.get().muted, false);
      assert.equal(posts.length, 2);
      await call.roomEnded(ended);
      await started;
      await call.roomEnded(ended);
      t.mock.timers.tick(6000);
      assert.deepEqual(seen, new Set(['joining', 'connected']));
      assert.equal(dialogs, 0);
      assert.equal(medias[0].stopped, 1);
      assert.equal(medias.length, 2);
      assert.equal(mediaOptions().startMuted, false);
      assert.deepEqual(medias[1].camera, [true]);
      assert.equal(call.state.get().cameraOn, true);
      assert.equal(call.state.get().rejoining, false);
      assert.equal(call.state.get().roomId, 'R456');
      assert.deepEqual(
        posts.map((x) => x.method),
        ['rooms.join', 'rooms.join'],
      );
      assert.deepEqual(posts[1].params, { ...posts[0].params, thread_ts: ended.thread_root_ts, multidevice: true });
    });
  }

  for (const muted of [true, false]) {
    for (const cameraOn of [true, false]) {
      it(`restores the last mic and camera states after a partial end event (muted=${muted}, camera=${cameraOn})`, async () => {
        const { call, callbacks, medias, mediaOptions } = setup({ autoRejoin: () => true, restarts: [replacement] });
        await call.join('C1', { muted: !muted, cameraOn: !cameraOn });
        call.toggleMute();
        await call.toggleCamera();
        await call.toggleScreenShare();
        callbacks().onEnded('ended', true);
        await call.roomEnded({ ...ended, thread_root_ts: undefined });
        await call.roomEnded(ended);
        assert.equal(mediaOptions().startMuted, muted);
        assert.deepEqual(medias[1].muted, muted ? [true] : []);
        assert.deepEqual(medias[1].camera, cameraOn ? [true] : []);
        assert.equal(call.state.get().muted, muted);
        assert.equal(call.state.get().cameraOn, cameraOn);
        assert.equal(call.state.get().screenSharing, false);
      });
    }
  }

  it('ignores unrelated events, short huddles, voluntary leaves and removal', async () => {
    const { call, callbacks, posts } = setup({ autoRejoin: () => true });
    await call.join('C1');
    for (const value of [
      null,
      {},
      { ...ended, id: 'OTHER' },
      { ...ended, has_ended: false },
      { ...ended, channels: ['C2'] },
    ]) {
      await call.roomEnded(value);
      assert.equal(call.state.get().status, 'connected');
    }
    await call.roomEnded({ ...ended, date_end: ended.date_start + 3600 });
    assert.equal(call.state.get().status, 'idle');
    await call.join('C1');
    await call.leave();
    await call.roomEnded(ended);
    assert.equal(call.state.get().status, 'idle');
    await call.join('C1');
    callbacks().onEnded('Removed', false);
    await call.roomEnded(ended);
    assert.equal(call.state.get().status, 'failed');
    assert.equal(posts.filter((x) => x.params.thread_ts).length, 0);
  });

  it('requires Slack confirmation and never falls back to a channel huddle', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let dialogs = 0;
    const { call, callbacks, posts } = setup({ autoRejoin: () => true, onMeetingEnded: () => dialogs++ });
    await call.join('C1');
    callbacks().onEnded('ended', true);
    await call.roomEnded({ ...ended, thread_root_ts: '0.000' });
    assert.equal(call.state.get().rejoining, true);
    t.mock.timers.tick(5001);
    await call.roomEnded(ended);
    assert.equal(dialogs, 1);
    assert.equal(call.state.get().status, 'idle');
    assert.equal(posts.length, 1);
  });

  it('cancels the pending restart on leave before confirmation', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let dialogs = 0;
    const { call, callbacks, posts } = setup({ autoRejoin: () => true, onMeetingEnded: () => dialogs++ });
    await call.join('C1');
    callbacks().onEnded('ended', true);
    await call.leave();
    t.mock.timers.tick(6000);
    await call.roomEnded(ended);
    assert.equal(dialogs, 0);
    assert.equal(posts.length, 1);
    assert.equal(call.state.get().status, 'idle');
  });

  for (const outcome of ['success', 'old room', 'leave', 'disable']) {
    it('bounds the retry when Slack initially returns the expired room: ' + outcome, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      let enabled = true;
      const { call, posts } = setup({
        autoRejoin: () => enabled,
        restarts: [JOINED, outcome === 'old room' ? JOINED : replacement],
      });
      await call.join('C1');
      const restarting = call.roomEnded(ended);
      await Promise.resolve();
      t.mock.timers.tick(999);
      assert.equal(posts.length, 2);
      if (outcome === 'leave') await call.leave();
      if (outcome === 'disable') enabled = false;
      t.mock.timers.tick(1);
      await restarting;
      const retry = outcome === 'success' || outcome === 'old room';
      assert.equal(posts.length, retry ? 3 : 2);
      if (retry) assert.deepEqual(posts[1], posts[2]);
      assert.equal(
        call.state.get().status,
        outcome === 'success' ? 'connected' : outcome === 'old room' ? 'failed' : 'idle',
      );
    });
  }
  it('leaves before starting media if Slack returns a different thread', async () => {
    const { call, posts, medias } = setup({
      autoRejoin: () => true,
      restarts: [{ ...replacement, huddle: { thread_root_ts: '123.456' } }],
    });
    await call.join('C1');
    await call.roomEnded(ended);
    assert.equal(medias.length, 1);
    assert.equal(call.state.get().status, 'failed');
    assert.equal(posts.at(-1)?.method, 'rooms.leave');
    assert.equal(posts.at(-1)?.params.call_id, 'R456');
  });

  it('cleans up the new attendee if the user cancels while connecting', async () => {
    const { call, posts, medias, release, holdMedia } = setup({ autoRejoin: () => true, restarts: [replacement] });
    await call.join('C1');
    holdMedia.enabled = true;
    const restarting = call.roomEnded(ended);
    await new Promise((resolve) => setImmediate(resolve));
    await call.leave();
    release();
    await restarting;
    assert.equal(call.state.get().status, 'idle');
    assert.equal(medias[1].stopped, 1);
    assert.equal(posts.at(-1)?.method, 'rooms.leave');
    assert.equal(posts.at(-1)?.params.call_id, 'R456');
  });
});

describe('huddleCall raised hands', () => {
  it('toggles your hand only while connected and clears it when leaving', async () => {
    const { call, mediaOptions } = setup();
    call.toggleHand();
    assert.equal(call.state.get().raisedHands.size, 0);
    await call.join('C1');
    assert.equal(mediaOptions().roomId, 'R123');
    call.toggleHand();
    assert.deepEqual([...call.state.get().raisedHands], ['a1']);
    call.toggleHand();
    assert.equal(call.state.get().raisedHands.size, 0);
    call.toggleHand();
    await call.leave();
    assert.equal(call.state.get().raisedHands.size, 0);
  });

  it('ignores hand updates from a previous call', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    const old = callbacks();
    old.onStickersChanged(new Map([['device2', 'raised_hand']]));
    assert.deepEqual([...call.state.get().raisedHands], ['device2']);
    call.toggleSticker('coffee');
    assert.equal(call.state.get().stickers.get('a1'), 'coffee');
    assert.equal(call.state.get().raisedHands.size, 0);
    call.toggleSticker('coffee');
    assert.equal(call.state.get().stickers.size, 0);
    await call.leave();
    await call.join('C2');
    old.onStickersChanged(new Map([['device2', 'raised_hand']]));
    assert.equal(call.state.get().raisedHands.size, 0);
  });
});

describe('huddleCall join', () => {
  it('joins via rooms.join and connects Chime with the returned credentials as you', async () => {
    const { call, posts, mediaOptions } = setup();
    await call.join('C1');
    assert.deepEqual(posts[0], {
      team: 'T1',
      method: 'rooms.join',
      params: { channel_id: 'C1', regions: 'us-east-2' },
    });
    assert.deepEqual(mediaOptions().credentials, JOINED.call.free_willy);
    assert.equal(mediaOptions().localUserId, 'U_ME');
    const state = call.state.get();
    assert.equal(state.status, 'connected');
    assert.equal(state.roomId, 'R123');
    assert.equal(state.localUserId, 'U_ME');
  });

  it('joins alongside your other devices only when asked', async () => {
    const { call, posts } = setup();
    await call.join('C1', { multiDevice: true });
    assert.deepEqual(posts[0].params, { channel_id: 'C1', regions: 'us-east-2', multidevice: true });
    assert.equal(call.state.get().multiDevice, true);
  });

  it('starts muted when Slack asked for a muted join', async () => {
    const { call, medias, mediaOptions } = setup();
    await call.join('C1', { muted: true });
    // Muted before audio starts, not just after it connects.
    assert.equal(mediaOptions().startMuted, true);
    assert.deepEqual(medias[0].muted, [true]);
    assert.equal(call.state.get().muted, true);
  });

  it('rejoining the huddle you are in is a no-op', async () => {
    const { call, posts } = setup();
    await call.join('C1');
    await call.join('C1');
    assert.equal(posts.filter((post) => post.method === 'rooms.join').length, 1);
  });

  it('switching huddles leaves the first one', async () => {
    const { call, posts, medias } = setup();
    await call.join('C1');
    await call.join('C2');
    assert.equal(medias[0].stopped, 1);
    assert.deepEqual(
      posts.map((post) => post.method),
      ['rooms.join', 'rooms.leave', 'rooms.join'],
    );
    assert.equal(call.state.get().channelId, 'C2');
  });

  it('shows why joining failed when Slack refuses', async () => {
    const { call } = setup({ joinError: new SlackApiError('rooms.join', 'not_in_channel') });
    await call.join('C1');
    const state = call.state.get();
    assert.equal(state.status, 'failed');
    assert.match(state.message, /not_in_channel/);
    call.dismiss();
    assert.equal(call.state.get().status, 'idle');
  });

  it('explains a missing free_willy blob (no attendee was handed out, so there is nothing to rooms.leave)', async () => {
    const { call, posts } = setup({ joinResult: { call: { call_id: 'R9' } } });
    await call.join('C1');
    assert.match(call.state.get().message, /audio credentials/);
    assert.doesNotMatch(call.state.get().message, /free_willy/);
    assert.deepEqual(
      posts.map((sent) => sent.method),
      ['rooms.join'],
    );
  });

  it("leaves with Slack's own rooms.leave arguments when audio fails after rooms.join", async () => {
    const { call, posts } = setup({ mediaError: new Error('global is not defined') });
    await call.join('C1');
    assert.deepEqual(posts.at(-1), {
      team: 'T1',
      method: 'rooms.leave',
      params: { channel_id: 'C1', call_id: 'R123', attendee_id: 'a1', reason: 'user_initiated' },
      keepalive: false,
    });
  });

  it('leaves the Slack room again if audio fails to connect', async () => {
    const { call, posts } = setup({ mediaError: new Error('Microphone access was blocked.') });
    await call.join('C1');
    assert.match(call.state.get().message, /Microphone access was blocked/);
    assert.equal(posts.at(-1)?.method, 'rooms.leave');
  });

  it('hanging up while audio connects stops the session and leaves the room', async () => {
    const harness = setup();
    harness.holdMedia.enabled = true;
    const joining = harness.call.join('C1');
    await new Promise((resolve) => setImmediate(resolve));
    await harness.call.leave();
    harness.release();
    await joining;
    assert.equal(harness.medias[0].stopped, 1);
    assert.equal(harness.call.state.get().status, 'idle');
    assert.equal(harness.posts.at(-1)?.method, 'rooms.leave');
  });

  it('cancels a connection in progress on leave, and only then', async () => {
    const harness = setup();
    harness.holdMedia.enabled = true;
    const joining = harness.call.join('C1');
    await new Promise((resolve) => setImmediate(resolve));
    const { signal } = harness.mediaOptions();
    assert.equal(signal?.aborted, false);
    await harness.call.leave();
    assert.equal(signal?.aborted, true);
    harness.release();
    await joining;
  });

  it('does not join the second huddle when you leave while switching', async () => {
    const harness = setup();
    await harness.call.join('C1');
    harness.holdPost.method = 'rooms.leave';
    const switching = harness.call.join('C2');
    await new Promise((resolve) => setImmediate(resolve));
    await harness.call.leave();
    harness.holdPost.release!();
    await switching;
    assert.equal(harness.call.state.get().status, 'idle');
    assert.equal(harness.medias.length, 1);
    assert.equal(harness.posts.filter(({ method }) => method === 'rooms.join').length, 1);
  });

  it('never joins once closed, even midway through switching', async () => {
    const harness = setup();
    await harness.call.join('C1');
    harness.holdPost.method = 'rooms.leave';
    const switching = harness.call.join('C2');
    await new Promise((resolve) => setImmediate(resolve));
    await harness.call.close();
    harness.holdPost.release!();
    await switching;
    await harness.call.join('C3');
    assert.equal(harness.call.state.get().status, 'idle');
    assert.equal(harness.posts.filter(({ method }) => method === 'rooms.join').length, 1);
  });
});

describe('rejoining for fresh audio', () => {
  it('joins the same huddle again, muted as it was, without telling Slack you left', async () => {
    const { call, callbacks, posts, mediaOptions } = setup();
    await call.join('C1', { muted: true });
    callbacks().onAudioStalled(true);
    assert.equal(call.state.get().audioStalled, true);
    const before = posts.length;
    const rejoining = call.rejoin();
    assert.deepEqual([call.state.get().status, call.state.get().rejoining], ['joining', true]);
    await rejoining;
    const { status, audioStalled, rejoining: still } = call.state.get();
    assert.deepEqual([status, audioStalled, still], ['connected', false, false]);
    assert.equal(mediaOptions().startMuted, true);
    assert.deepEqual(
      posts.slice(before).map(({ method }) => method),
      ['screenhero.rooms.info', 'rooms.join'],
    );
  });

  it('tells Slack you left when you hang up halfway', async () => {
    const { call, posts } = setup();
    await call.join('C1');
    const rejoining = call.rejoin();
    const before = posts.length;
    await call.leave();
    await rejoining;
    assert.equal(call.state.get().status, 'idle');
    assert.ok(posts.slice(before).some(({ method }) => method.includes('leave')));
  });
});

describe('trying again', () => {
  const joins = (posts: { method: string }[]) => posts.filter(({ method }) => method === 'rooms.join').length;

  it('rejoins a dropped call in the same huddle, muted as it was, with the camera off', async () => {
    const { call, callbacks, posts, mediaOptions } = setup();
    await call.join('C1', { muted: true, cameraOn: true, multiDevice: true });
    callbacks().onEnded('The connection dropped.', false);
    const { status, channelId, message, canRetry } = call.state.get();
    assert.deepEqual([status, channelId, message, canRetry], ['failed', 'C1', 'The connection dropped.', true]);
    await call.retry();
    assert.equal(call.state.get().status, 'connected');
    assert.equal(call.state.get().cameraOn, false);
    assert.equal(mediaOptions().startMuted, true);
    assert.deepEqual(posts.at(-2), { team: 'T1', method: 'screenhero.rooms.info', params: { room: 'R123' } });
    assert.equal(posts.at(-1)?.params.multidevice, true);
  });

  it('can join again after being removed or joining on another device', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    callbacks().onEnded('You joined this huddle on another device.', false, true);
    const { status, canRetry, removed } = call.state.get();
    assert.deepEqual([status, canRetry, removed], ['failed', true, true]);
    await call.retry();
    assert.deepEqual([call.state.get().status, call.state.get().removed], ['connected', false]);
  });

  it('comes back muted when the call dropped while holding to talk', async () => {
    const { call, callbacks, mediaOptions } = setup();
    await call.join('C1', { muted: true });
    call.pressMuteKey(0);
    callbacks().onEnded('The connection dropped.', false);
    await call.retry();
    assert.equal(mediaOptions().startMuted, true);
  });

  it('does not start a new huddle when the old one is over', async () => {
    const { call, callbacks, posts } = setup({ roomInfo: () => ({ id: 'R123', has_ended: true }) });
    await call.join('C1');
    callbacks().onEnded('The connection dropped.', false);
    await call.retry();
    assert.equal(call.state.get().message, 'This huddle has ended.');
    assert.equal(call.state.get().canRetry, false);
    await call.retry();
    assert.equal(joins(posts), 1);
  });

  it('checks the huddle again after a retry that could not reach Slack', async () => {
    let offline = true;
    const { call, callbacks, posts } = setup({
      roomInfo: () => {
        if (offline) throw new Error('Failed to fetch');
        return { id: 'R123', has_ended: true };
      },
    });
    await call.join('C1');
    callbacks().onEnded('The connection dropped.', false);
    await call.retry();
    assert.match(call.state.get().message, /Failed to fetch/);
    assert.equal(call.state.get().canRetry, true);
    offline = false;
    await call.retry();
    assert.equal(call.state.get().message, 'This huddle has ended.');
    assert.equal(joins(posts), 1);
  });

  it('keeps every choice you made when joining itself failed', async () => {
    const { call, posts } = setup({ joinError: new Error('nope') });
    await call.join('C1', { muted: true, cameraOn: true, multiDevice: true });
    await call.retry();
    assert.equal(joins(posts), 2);
    assert.deepEqual(posts[1], posts[0]);
  });
});

it('reports a camera that could not start on join and stays in the call', async () => {
  const errors: unknown[] = [];
  const cameraError = new Error('Camera access was blocked.');
  const { call } = setup({ cameraError, onCameraFailed: (error) => errors.push(error) });
  await call.join('C1', { cameraOn: true });
  assert.deepEqual(errors, [cameraError]);
  assert.equal(call.state.get().status, 'connected');
});

describe('keyboard mute', () => {
  it('opens the mic immediately, ignores repeats and mutes once on release', async () => {
    const cues: boolean[] = [];
    const { call, medias } = setup({ onKeyboardMute: (muted) => cues.push(muted) });
    await call.join('C1', { muted: true });
    call.pressMuteKey(0);
    assert.equal(call.state.get().muted, false);
    assert.deepEqual(cues, [false]);
    call.pressMuteKey(250);
    call.releaseMuteKey(300);
    call.releaseMuteKey(400);
    assert.equal(call.state.get().muted, true);
    assert.deepEqual(cues, [false, true]);
    assert.deepEqual(medias[0].muted, [true, false, true]);
  });

  it('handles a native release when Command swallows keyup and ignores late releases', async () => {
    const cues: boolean[] = [];
    const { call } = setup({ onKeyboardMute: (muted) => cues.push(muted) });
    await call.join('C1', { muted: true });
    const first = call.pressMuteKey(100)!;
    first(450);
    assert.equal(call.state.get().muted, true);
    call.releaseMuteKey(600);
    const second = call.pressMuteKey(700)!;
    first(800);
    assert.equal(call.state.get().muted, false);
    second(780);
    call.releaseMuteKey(1300);
    assert.equal(call.state.get().muted, false);
    assert.deepEqual(cues, [false, true, false]);
  });

  it('keeps a tap toggled and never unmutes on release when the mic started live', async () => {
    const { call } = setup();
    await call.join('C1', { muted: true });
    call.pressMuteKey(0);
    call.releaseMuteKey(299);
    assert.equal(call.state.get().muted, false);
    call.pressMuteKey(310);
    call.releaseMuteKey(1500);
    assert.equal(call.state.get().muted, true);
  });

  it('mutes on interruption even before the hold threshold and respects subsequent manual changes', async () => {
    const { call } = setup();
    await call.join('C1', { muted: true });
    call.pressMuteKey(0);
    call.releaseMuteKey('cancel');
    assert.equal(call.state.get().muted, true);
    call.pressMuteKey(50);
    call.toggleMute();
    call.toggleMute();
    call.releaseMuteKey(1000);
    assert.equal(call.state.get().muted, false);
  });

  it('does not undo a remote mute or play a second sound', async () => {
    const cues: boolean[] = [];
    const { call, callbacks } = setup({ allowMute: () => true, onKeyboardMute: (muted) => cues.push(muted) });
    await call.join('C1', { muted: true });
    call.pressMuteKey(0);
    callbacks().onParticipantsChanged([{ attendeeId: 'peer', userId: 'U222' }]);
    callbacks().onPeerEvent?.({
      attendeeId: 'peer',
      userId: 'U222',
      message: { kind: 'mute', target: call.state.get().localAttendeeId },
    });
    call.releaseMuteKey(500);
    assert.equal(call.state.get().muted, true);
    assert.deepEqual(cues, [false]);
  });

  it('stays silent when the mic is missing or the call has ended', async () => {
    const { call } = setup({ micMissing: true, onKeyboardMute: () => assert.fail('unexpected sound') });
    await call.join('C1');
    call.pressMuteKey(0);
    call.releaseMuteKey(500);
    assert.equal(call.state.get().muted, true);
    await call.leave();
    call.pressMuteKey(600);
    call.releaseMuteKey(1100);
  });

  it('never carries a temporary unmute into the next huddle at the 24-hour limit', async () => {
    const { call, mediaOptions } = setup({ autoRejoin: () => true, restarts: [replacement] });
    await call.join('C1', { muted: true });
    call.pressMuteKey(0);
    await call.roomEnded(ended);
    assert.equal(mediaOptions().startMuted, true);
    call.releaseMuteKey(500);
    assert.equal(call.state.get().muted, true);
  });
});

describe('huddleCall without a microphone', () => {
  it('joins listening-only: muted, the hint on the mic button, and no rooms.leave', async () => {
    const { call, posts } = setup({ micMissing: true });
    await call.join('C1', { muted: false });
    const state = call.state.get();
    assert.equal(state.status, 'connected');
    assert.equal(state.micHint, 'No microphone was found. Plug one in to talk.');
    assert.equal(state.muted, true);
    assert.ok(posts.every((post) => post.method !== 'rooms.leave'));
  });

  it('keeps the mic button inert until the microphone recovers, then unmutes normally', async () => {
    const { call, medias, callbacks } = setup({ micMissing: true });
    await call.join('C1', { muted: false });
    call.toggleMute();
    assert.deepEqual(medias[0].muted, []);
    assert.equal(call.state.get().muted, true);
    callbacks().onMicSelected('default');
    assert.equal(call.state.get().micHint, '');
    assert.equal(call.state.get().muted, true);
    call.toggleMute();
    assert.deepEqual(medias[0].muted, [false]);
    assert.equal(call.state.get().muted, false);
  });

  it('keeps the live fallback separate from the next call’s preferred microphone', async () => {
    const { call, callbacks, mediaOptions } = setup();
    await call.join('C1');
    await call.selectAudioInput('usb');
    assert.equal(call.state.get().activeAudioInputId, 'usb');
    callbacks().onMicUnavailable('Unplugged');
    callbacks().onMicSelected('default');
    assert.equal(call.state.get().activeAudioInputId, 'default');
    assert.equal(call.state.get().muted, true);
    assert.equal(call.preferences.get().audioInputId, 'usb');
    await call.leave();
    assert.equal(call.state.get().activeAudioInputId, undefined);
    await call.join('C2');
    assert.equal(mediaOptions().audioInputId, 'usb');
  });

  it('picking a microphone in the settings clears the missing-mic state', async () => {
    const { call, medias, saved } = setup({ micMissing: true });
    await call.join('C1');
    await call.selectAudioInput('mic2');
    assert.equal(call.state.get().micHint, '');
    assert.deepEqual(medias[0].inputs, ['mic2']);
    assert.equal(saved.at(-1)?.audioInputId, 'mic2');
  });

  it('clears the missing-mic state when the call ends on its own', async () => {
    const { call, callbacks } = setup({ micMissing: true });
    await call.join('C1');
    callbacks().onEnded('The huddle ended.');
    const state = call.state.get();
    assert.equal(state.status, 'failed');
    assert.equal(state.micHint, '');
  });
});

describe('huddleCall in a call', () => {
  it('only accepts mute from a known, permitted attendee and cannot remotely unmute', async () => {
    const by: string[] = [];
    const { call, callbacks, medias } = setup({ allowMute: (id) => id === 'U222', onMutedBy: (id) => by.push(id) });
    await call.join('C1', { muted: false });
    const target = call.state.get().localAttendeeId;
    const send = (userId: string) =>
      callbacks().onPeerEvent?.({ attendeeId: 'peer', userId, message: { kind: 'mute', target } });
    send('U222');
    callbacks().onParticipantsChanged([{ attendeeId: 'peer', userId: 'U111' }]);
    send('U111');
    send('U222');
    assert.equal(call.state.get().muted, false);
    callbacks().onParticipantsChanged([{ attendeeId: 'peer', userId: 'U222' }]);
    send('U222');
    send('U222');
    assert.equal(call.state.get().muted, true);
    assert.deepEqual(by, ['U222']);
    assert.deepEqual(medias[0].muted, [true]);
    await call.leave();
  });

  it('stops broadcasts in audio only and never restarts them without a click', async () => {
    const { call, medias } = setup();
    await call.join('C1');
    await call.toggleCamera();
    await call.toggleScreenShare();
    await call.toggleAudioOnly();
    assert.equal(call.state.get().audioOnly, true);
    await call.toggleCamera();
    await call.toggleScreenShare();
    await call.toggleAudioOnly();
    assert.deepEqual(medias[0].camera, [true, false]);
    assert.equal(call.state.get().screenSharing, false);
    assert.equal(call.state.get().cameraOn, false);
    await call.toggleAudioOnly();
    await call.leave();
    assert.equal(call.state.get().audioOnly, false);
  });
  it('starts audio with the noise suppression setting and switches it live', async () => {
    const { call, medias, mediaOptions, callbacks } = setup();
    await call.setNoiseSuppression('browser');
    await call.join('C1');
    assert.equal(mediaOptions().noiseSuppression, 'browser');
    await call.setNoiseSuppression('off');
    await call.setNoiseSuppression('off');
    assert.deepEqual(medias[0].modes, ['off']);
    callbacks().onAudioProcessing({ active: 'browser', fallback: 'unsupported' });
    assert.deepEqual(call.state.get().audioProcessing, { active: 'browser', fallback: 'unsupported' });
  });

  it('applies a noise suppression change made while audio was connecting', async () => {
    const harness = setup();
    harness.holdMedia.enabled = true;
    const joining = harness.call.join('C1');
    await new Promise((resolve) => setImmediate(resolve));
    await harness.call.setNoiseSuppression('off');
    harness.release();
    await joining;
    assert.equal(harness.mediaOptions().noiseSuppression, 'voiceFocus');
    assert.deepEqual(harness.medias[0].modes, ['off']);
  });

  it('switches microphone and speaker independently, preserves mute, and remembers both for the next call', async () => {
    const { call, medias, mediaOptions } = setup();
    await call.join('C1', { muted: true });
    await call.selectAudioInput('macbook');
    await call.selectAudioOutput('earbuds');
    assert.deepEqual(medias[0].inputs, ['macbook']);
    assert.deepEqual(medias[0].outputs, ['earbuds']);
    assert.equal(call.state.get().muted, true);
    await call.leave();
    await call.join('C1', { muted: true });
    assert.equal(mediaOptions().audioInputId, 'macbook');
    assert.equal(mediaOptions().audioOutputId, 'earbuds');
  });

  it('tracks the active speaker, connection health, region and pings, resetting on leave', async () => {
    const joinResult = JSON.parse(JSON.stringify(JOINED));
    joinResult.call.free_willy.meeting.MediaRegion = 'us-east-2';
    const { call, callbacks } = setup({ joinResult });
    await call.join('C1');
    assert.equal(call.state.get().activeSpeaker, null);
    assert.equal(call.state.get().connectionHealth, 'good');
    assert.equal(call.state.get().mediaRegion, 'us-east-2');
    assert.deepEqual(call.pings.get(), []);

    const states: unknown[] = [];
    const unsubscribe = call.state.subscribe(() => states.push(call.state.get()));
    callbacks().onPing(80);
    callbacks().onPing(120);
    assert.deepEqual(
      call.pings.get().map((sample) => sample.ms),
      [80, 120],
    );
    assert.equal(states.length, 0, 'pings stay out of the call state');
    unsubscribe();

    callbacks().onActiveSpeaker('a2');
    callbacks().onConnectionHealth('poor');
    assert.equal(call.state.get().activeSpeaker, 'a2');
    assert.equal(call.state.get().connectionHealth, 'poor');

    await call.leave();
    assert.equal(call.state.get().activeSpeaker, null);
    assert.equal(call.state.get().connectionHealth, 'good');
    assert.equal(call.state.get().mediaRegion, '');
    assert.deepEqual(call.pings.get(), []);
  });

  it('keeps the last 40 pings', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    for (let ms = 1; ms <= 45; ms++) callbacks().onPing(ms);
    assert.equal(call.pings.get().length, 40);
    assert.equal(call.pings.get()[0].ms, 6);
    assert.equal(call.pings.get().at(-1)?.ms, 45);
  });

  it('does not save a device selection that failed', async () => {
    const { call, medias } = setup();
    await call.join('C1');
    medias[0].setAudioInput = async () => {
      throw new Error('device vanished');
    };
    await assert.rejects(call.selectAudioInput('missing'), /device vanished/);
    assert.equal(call.preferences.get().audioInputId, undefined);
  });
  it('remembers the token rooms.join worked with until you leave', async () => {
    const { call } = setup();
    assert.equal(call.joinedTeam(), null);
    await call.join('C1');
    assert.equal(call.joinedTeam()?.id, 'T1');
    await call.leave();
    assert.equal(call.joinedTeam(), null);
  });

  it('leaves: stops audio, tells Slack with the same token, and can keep the request alive through unload', async () => {
    const { call, posts, medias } = setup();
    await call.join('C1');
    await call.leave({ keepalive: true });
    assert.equal(medias[0].stopped, 1);
    assert.deepEqual(posts.at(-1), {
      team: 'T1',
      method: 'rooms.leave',
      params: { channel_id: 'C1', call_id: 'R123', attendee_id: 'a1', reason: 'unload' },
      keepalive: true,
    });
    assert.equal(call.state.get().status, 'idle');
  });

  it('a rooms.leave failure is only logged (audio is already disconnected)', async () => {
    const { call } = setup({ leaveError: new Error('room_not_found') });
    await call.join('C1');
    const warn = console.warn;
    console.warn = () => {};
    try {
      await call.leave();
    } finally {
      console.warn = warn;
    }
    assert.equal(call.state.get().status, 'idle');
  });

  it('a workspace without rooms.leave is not worth a console warning', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    const { call } = setup({ leaveError: new SlackApiError('rooms.leave', 'feature_not_enabled') });
    await call.join('C1');
    await call.leave();
    assert.equal(call.state.get().status, 'idle');
    assert.equal(warn.mock.callCount(), 0);
  });

  it('toggles mute on the media session', async () => {
    const { call, medias } = setup();
    await call.join('C1');
    call.toggleMute();
    call.toggleMute();
    assert.deepEqual(medias[0].muted, [true, false]);
    assert.equal(call.state.get().muted, false);
  });

  it('pins only connected devices for this call and drops pins as people leave', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    const me = call.state.get().localAttendeeId;
    const phone = { attendeeId: 'phone', userId: 'U2' };
    const laptop = { attendeeId: 'laptop', userId: 'U2' };
    const pins = () => [...call.state.get().pinnedAttendees];
    callbacks().onParticipantsChanged([phone, laptop]);
    call.togglePin('absent');
    call.togglePin('phone');
    call.togglePin(me);
    assert.deepEqual(pins(), ['phone', me]);
    call.togglePin('laptop');
    call.togglePin('phone');
    assert.deepEqual(pins(), [me, 'laptop']);
    callbacks().onParticipantsChanged([phone]);
    assert.deepEqual(pins(), [me]);
    await call.leave();
    call.togglePin(me);
    assert.deepEqual(pins(), []);
  });

  it('keeps a pin through a dropped connection, even under a new attendee id', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    const pins = () => [...call.state.get().pinnedAttendees];
    const { onParticipantsChanged } = callbacks();
    onParticipantsChanged([{ attendeeId: 'old', userId: 'U2' }]);
    call.togglePin('old');
    onParticipantsChanged([], [{ attendeeId: 'old', userId: 'U2', index: 0 }]);
    assert.deepEqual([pins(), call.state.get().participants], [['old'], []]);
    onParticipantsChanged([{ attendeeId: 'new', userId: 'U2' }]);
    assert.deepEqual(pins(), ['new']);
  });

  it('records speakers, muted people, participants and tiles from the media session', async () => {
    const harness = setup();
    await harness.call.join('C1');
    const callbacks = harness.callbacks();
    callbacks.onParticipantsChanged([
      { attendeeId: 'me', userId: 'U_ME' },
      { attendeeId: 'u2-laptop', userId: 'U2' },
      { attendeeId: 'u2-phone', userId: 'U2' },
      { attendeeId: 'u3', userId: 'U3' },
    ]);
    callbacks.onSpeaking(new Set(['u2-phone']));
    callbacks.onMutedChanged(new Set(['u3']));
    callbacks.onTilesChanged([{ tileId: 1, userId: 'U2', isLocal: false, isContent: false }]);
    const state = harness.call.state.get();
    assert.deepEqual([...state.speaking], ['U2']);
    assert.deepEqual([...state.speakingAttendees], ['u2-phone']);
    assert.deepEqual([...state.mutedAttendees], ['u3']);
    assert.deepEqual(state.participants, ['U_ME', 'U2', 'U3']);
    assert.equal(state.attendees.length, 4);
    assert.equal(state.tiles.length, 1);
  });

  it('keeps one speaker across surfaces and pauses until they leave or another person speaks', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    const { onParticipantsChanged, onSpeaking } = callbacks();
    const me = { attendeeId: 'mine', userId: 'U_ME' };
    const peer = { attendeeId: 'other', userId: 'U2' };
    const speaker = () => call.state.get().lastSpeaker;
    onParticipantsChanged([me, peer]);
    assert.equal(speaker(), null);
    onSpeaking(new Set(['mine', 'other']));
    assert.deepEqual([...call.state.get().speaking], ['U2', 'U_ME']);
    assert.equal(speaker(), 'U2');
    onSpeaking(new Set(['mine']));
    assert.equal(speaker(), 'U_ME');
    onSpeaking(new Set(['mine', 'other']));
    assert.equal(speaker(), 'U_ME');
    onSpeaking(new Set(['other']));
    onSpeaking(new Set());
    assert.equal(speaker(), 'U2');
    onParticipantsChanged([me]);
    assert.equal(speaker(), null);
    onSpeaking(new Set(['mine']));
    await call.leave();
    assert.equal(speaker(), null);
  });

  it('shows why the call ended when Chime drops it', async () => {
    const harness = setup();
    await harness.call.join('C1');
    harness.callbacks().onEnded('The huddle ended.');
    assert.deepEqual(
      [harness.call.state.get().status, harness.call.state.get().message],
      ['failed', 'The huddle ended.'],
    );
  });

  it('turns the camera on and off, and keeps it off when it fails to start', async () => {
    const { call, medias } = setup();
    await call.join('C1');
    await call.toggleCamera();
    await call.toggleCamera();
    assert.deepEqual(medias[0].camera, [true, false]);

    const failing = setup({ cameraError: new Error('Camera access was blocked.') });
    await failing.call.join('C1');
    await assert.rejects(failing.call.toggleCamera(), /Camera access was blocked/);
    assert.equal(failing.call.state.get().cameraOn, false);
  });

  it("ignores controls when you're not in a huddle", async () => {
    const { call, medias } = setup();
    call.toggleMute();
    await call.toggleCamera();
    assert.equal(medias.length, 0);
    assert.equal(call.state.get().status, 'idle');
  });
});

describe('huddle call log', () => {
  it('records the join steps and the failure with its stack', async () => {
    const { call } = setup({ mediaError: new TypeError('qv.default is not a constructor') });
    await call.join('C1');
    const text = call.log.format();
    assert.match(text, /joining the huddle in C1/);
    assert.match(text, /rooms\.join ok with team T1: room R123/);
    assert.match(text, /ERROR join failed: TypeError: qv\.default is not a constructor\n\s+at /);
    assert.match(text, /rooms\.leave sent for R123/);
  });

  it("never shows the attendee's join token", async () => {
    const joinResult = JSON.parse(JSON.stringify(JOINED));
    joinResult.call.free_willy.attendee.JoinToken = 'JOINTOKEN-SECRET-123';
    const { call } = setup({ joinResult, mediaError: new Error('failed with JOINTOKEN-SECRET-123 in it') });
    await call.join('C1');
    assert.ok(!call.log.format().includes('JOINTOKEN-SECRET-123'));
    assert.match(call.log.format(), /Chime meeting m/);
  });

  it('starts a fresh log for each join attempt', async () => {
    const { call } = setup({ joinError: new Error('first') });
    await call.join('C1');
    await call.join('C2');
    assert.doesNotMatch(call.log.format(), /in C1/);
    assert.match(call.log.format(), /in C2/);
  });
});

describe('huddleCall video choices', () => {
  it('starts the call with your camera, background and effect', async () => {
    const { call, mediaOptions } = setup({ images: [{ id: 'bg-1', url: 'data:image/jpeg;base64,AA' }] });
    await call.setBackground('bg-1');
    await call.selectVideoInput('cam-2');
    await call.join('C1');
    assert.deepEqual(mediaOptions().videoPlan, {
      deviceId: 'cam-2',
      background: { kind: 'image', id: 'bg-1', url: 'data:image/jpeg;base64,AA' },
      effect: null,
      camera: true,
    });
  });

  it('switches the effect live while in a call, and remembers it', async () => {
    const { call, medias, saved } = setup();
    await call.join('C1');
    await call.setEffect('fx-mine');
    assert.equal(medias[0].plans.at(-1)?.effect?.id, 'fx-mine');
    assert.equal(saved.at(-1)?.effectId, 'fx-mine');
  });

  it("keeps the previous effect when the new one doesn't compile", async () => {
    const { call } = setup({ shaderError: new ShaderCompileError(["Error (line 1): 'x' : undeclared identifier"]) });
    await call.join('C1');
    await assert.rejects(call.setEffect('fx-mine'), /didn't compile: Error \(line 1\)/);
    assert.equal(call.preferences.get().effectId, null);
  });

  it('saves new effects and changes to yours, using each one', async () => {
    const { call, medias } = setup();
    await call.join('C1');
    const id = await call.saveNewEffect('Mine', 'void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }');
    assert.equal(call.preferences.get().effects.find((effect) => effect.id === id)?.name, 'Mine 2');
    assert.equal(call.preferences.get().effectId, id);
    await call.saveEffect('fx-mine', 'Renamed', 'void mainImage(out vec4 c, in vec2 p) {}');
    assert.equal(call.preferences.get().effects[0].name, 'Renamed');
    assert.equal(medias[0].plans.at(-1)?.effect?.id, 'fx-mine');
  });

  it('deleting the effect in use goes back to none', async () => {
    const { call } = setup();
    await call.setEffect('fx-mine');
    await call.removeEffect('fx-mine');
    assert.equal(call.preferences.get().effectId, null);
    assert.deepEqual(call.preferences.get().effects, []);
  });
});

describe('huddleCall captions', () => {
  const transcript = (resultId: string, text: string, isPartial = false) => ({
    resultId,
    isPartial,
    words: [{ userId: 'U_OTHER', text, startMs: 1000, endMs: 1300 }],
  });
  const methods = (posts: { method: string }[]) => posts.map((post) => post.method);
  const settle = async () => {
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
  };

  it('asks Slack to transcribe with the token rooms.join used, and shows only what was said since', async () => {
    const { call, posts, callbacks } = setup();
    await call.join('C1');
    callbacks().onTranscript(transcript('r0', 'before'));
    await call.toggleCaptions();
    assert.deepEqual(posts.at(-1), {
      team: 'T1',
      method: 'rooms.startTranscription',
      params: { call_id: 'R123' },
      keepalive: undefined,
    });
    assert.equal(call.state.get().captionsOn, true);
    assert.equal(call.state.get().transcriptionRequested, true);
    assert.ok(call.state.get().captionsSince > 0);
    callbacks().onTranscript(transcript('r1', 'hello'));
    assert.deepEqual(
      call.state.get().captions.map((word) => word.text),
      ['before', 'hello'],
    );
    await call.toggleCaptions();
    assert.deepEqual(posts.at(-1)?.method, 'rooms.stopTranscription');
    assert.equal(call.state.get().captionsOn, false);
    assert.equal(call.state.get().transcriptionRequested, false);
  });

  it('hands every result to the transcript, captions on or off', async () => {
    const results: [string, string, boolean][] = [];
    const { call, callbacks } = setup({
      onTranscript: (roomId, result) => results.push([roomId, result.resultId, result.isPartial]),
    });
    await call.join('C1');
    callbacks().onTranscript(transcript('r1', 'hel', true));
    callbacks().onTranscript(transcript('r1', 'hello'));
    assert.deepEqual(results, [
      ['R123', 'r1', true],
      ['R123', 'r1', false],
    ]);
    assert.equal(call.state.get().transcribing, true);
  });

  it('follows Chime’s transcription status, and forgets unfinished words when it stops', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    callbacks().onTranscriptionStatus({ state: 'started', languageCode: 'en-US', message: '' });
    assert.equal(call.state.get().transcribing, true);
    assert.equal(call.state.get().captionLanguage, 'en-US');
    callbacks().onTranscript(transcript('r1', 'done'));
    callbacks().onTranscript(transcript('r2', 'half', true));
    callbacks().onTranscriptionStatus({ state: 'failed', languageCode: null, message: 'Quota' });
    const state = call.state.get();
    assert.equal(state.transcribing, false);
    assert.equal(state.transcriptionFailure, 'Quota');
    assert.equal(state.captionLanguage, 'en-US');
    assert.deepEqual(
      state.captions.map((word) => word.text),
      ['done'],
    );
  });

  it('asks Slack once for the captions and the Captions page, and releases it when neither wants it', async () => {
    const { call, posts } = setup();
    await call.join('C1');
    await call.setTranscriptionWanted('page', true);
    await call.toggleCaptions();
    await call.toggleCaptions();
    assert.deepEqual(methods(posts), ['rooms.join', 'rooms.startTranscription']);
    await call.setTranscriptionWanted('page', false);
    assert.deepEqual(methods(posts), ['rooms.join', 'rooms.startTranscription', 'rooms.stopTranscription']);
    await call.setTranscriptionWanted('page', false);
    assert.equal(methods(posts).length, 3);
  });

  it('doesn’t ask for transcription outside a huddle', async () => {
    const { call, posts } = setup();
    await call.setTranscriptionWanted('page', true);
    assert.deepEqual(posts, []);
  });

  it('remembers reconnecting', async () => {
    const { call, callbacks } = setup();
    await call.join('C1');
    callbacks().onReconnecting(true);
    assert.equal(call.state.get().reconnecting, true);
    callbacks().onReconnecting(false);
    assert.equal(call.state.get().reconnecting, false);
  });

  it('turns captions back off and reports why when Slack refuses', async () => {
    const { call, posts } = setup({
      startTranscriptionError: new SlackApiError('rooms.startTranscription', 'permission_denied'),
    });
    await call.join('C1');
    await assert.rejects(call.toggleCaptions(), /permission_denied/);
    assert.equal(call.state.get().captionsOn, false);
    await call.leave();
    assert.deepEqual(methods(posts), ['rooms.join', 'rooms.startTranscription', 'rooms.leave']);
  });

  it('remembers captions you turn on or off, but not Slack refusing or the huddle ending', async () => {
    const chosen: boolean[] = [];
    const onCaptionsChosen = (on: boolean) => void chosen.push(on);
    const { call } = setup({ onCaptionsChosen });
    await call.join('C1');
    await call.toggleCaptions();
    assert.deepEqual(chosen, [true]);
    await call.leave();
    await call.join('C1');
    assert.deepEqual(chosen, [true]);
    await call.toggleCaptions();
    await call.toggleCaptions();
    assert.deepEqual(chosen, [true, true, false]);

    const refused = setup({
      onCaptionsChosen,
      startTranscriptionError: new SlackApiError('rooms.startTranscription', 'permission_denied'),
    });
    await refused.call.join('C1');
    await assert.rejects(refused.call.toggleCaptions());
    assert.deepEqual(chosen, [true, true, false]);
  });

  it('releases transcription when you leave, even through unload', async () => {
    const { call, posts } = setup();
    await call.join('C1');
    await call.toggleCaptions();
    await call.leave({ keepalive: true });
    const stop = posts.find((post) => post.method === 'rooms.stopTranscription');
    assert.deepEqual(stop, {
      team: 'T1',
      method: 'rooms.stopTranscription',
      params: { call_id: 'R123' },
      keepalive: true,
    });
    assert.equal(posts.at(-1)?.method, 'rooms.leave');
    assert.equal(call.state.get().captionsOn, false);
  });

  it('releases transcription that Slack started after you had already left', async () => {
    const { call, posts, holdPost } = setup();
    await call.join('C1');
    holdPost.method = 'rooms.startTranscription';
    const turningOn = call.toggleCaptions();
    await settle();
    await call.leave();
    holdPost.method = '';
    holdPost.release?.();
    await turningOn;
    assert.deepEqual(methods(posts), [
      'rooms.join',
      'rooms.startTranscription',
      'rooms.leave',
      'rooms.stopTranscription',
    ]);
  });

  it('releases transcription when Chime ends the call', async () => {
    const { call, posts, callbacks } = setup();
    await call.join('C1');
    await call.toggleCaptions();
    callbacks().onEnded('The huddle ended.');
    await Promise.resolve();
    assert.equal(posts.at(-1)?.method, 'rooms.stopTranscription');
  });

  it("does nothing when you're not in a huddle", async () => {
    const { call, posts } = setup();
    await call.toggleCaptions();
    assert.deepEqual(posts, []);
    assert.equal(call.state.get().captionsOn, false);
  });
});
