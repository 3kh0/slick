import { it } from 'node:test';
import assert from 'node:assert/strict';
import type { PluginChannel } from '../../../../app/bridge.ts';
import { nativeAudio, SHARE_AUDIO_LOST, ShareCancelled, shareDisplay } from '../../media/shareAudio.ts';
import { screenShare } from '../../media/screenShare.ts';

const limits = { videoWidth: 1920, videoHeight: 1080, videoFrameRate: 30 };

for (const audioEnabled of [false, true]) {
  it(
    audioEnabled
      ? 'shares video only when macOS cannot isolate full-screen audio from the call'
      : 'uses one macOS picker, drops unexpected loopback and tears down the observer on end',
    async (t) => {
      const video = Object.assign(new EventTarget(), {
        getSettings: () => ({ displaySurface: 'monitor' }),
        applyConstraints: async () => {},
        stop() {},
      });
      let stopped = 0;
      const audio = {
        stop() {
          stopped++;
        },
      };
      const audioTracks = [audio];
      const stream = {
        getVideoTracks: () => [video],
        getAudioTracks: () => audioTracks,
        getTracks: () => [video, ...audioTracks],
        removeTrack: () => audioTracks.pop(),
      };
      const requests: string[] = [];
      const notices: string[] = [];
      const main: PluginChannel = {
        call: async <T>(method: string, ...args: unknown[]) => {
          requests.push(method);
          if (method === 'selectedShare') {
            assert.equal(args[1], audioEnabled);
            return { source: 'screen' } as T;
          }
          return true as T;
        },
        on: () => assert.fail(),
      };
      Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' });
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getDisplayMedia: async (options: DisplayMediaStreamOptions) => {
            requests.push('picker');
            assert.equal(options.audio, false);
            return stream;
          },
        },
      });
      t.after(() => {
        Reflect.deleteProperty(navigator, 'platform');
        Reflect.deleteProperty(navigator, 'mediaDevices');
      });
      const ac = new AbortController();
      const media = await shareDisplay(
        limits,
        ac.signal,
        main,
        audioEnabled,
        (message) => notices.push(message),
        (kind) => assert.equal(kind, 'screen'),
      );
      assert.deepEqual(media.getVideoTracks(), [video]);
      assert.equal(media.getAudioTracks().length, 0);
      assert.equal(notices.length, audioEnabled ? 1 : 0);
      if (audioEnabled) assert.match(notices[0], /video only/);
      assert.equal(stopped, 1);
      video.dispatchEvent(new Event('ended'));
      ac.abort();
      assert.deepEqual(requests, ['watchShare', 'picker', 'selectedShare', 'stopShare']);
    },
  );
}

it('cancelling the picker releases the native request without retrying or sharing', async (t) => {
  const requests: string[] = [];
  const main: PluginChannel = {
    call: async <T>(method: string) => {
      requests.push(method);
      return true as T;
    },
    on: () => assert.fail(),
  };
  Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getDisplayMedia: async () => {
        requests.push('picker');
        throw Error('cancelled');
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(navigator, 'platform');
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });
  const share = screenShare(
    { startContentShare: async () => assert.fail(), stopContentShare: () => assert.fail() },
    (signal) =>
      shareDisplay(
        limits,
        signal,
        main,
        true,
        () => assert.fail(),
        () => assert.fail(),
      ),
    () => assert.fail(),
  );
  await assert.rejects(share.set(true), /cancelled/);
  assert.deepEqual(requests, ['watchShare', 'picker', 'stopShare']);
});

for (const mode of ['window', 'cancel', 'portal'] as const) {
  it('uses one desktop picker and never falls back to system loopback for ' + mode, async (t) => {
    const requests: string[] = [];
    const video = Object.assign(new EventTarget(), { getSettings: () => ({ displaySurface: 'monitor' }) });
    let stopped = false;
    const tracks = [
      {
        stop: () => {
          stopped = true;
        },
      },
    ];
    const main: PluginChannel = {
      async call<T>(method: string, ...args: unknown[]) {
        requests.push(method);
        if (method === 'prepareSharePicker') {
          assert.deepEqual(args.slice(1), ['call', 120, 330, true]);
          return (mode !== 'portal') as T;
        }
        if (method === 'finishSharePicker') {
          assert.equal(args[1], mode !== 'cancel');
          return (mode === 'cancel' ? 'cancelled' : { source: 'window' }) as T;
        }
        return undefined as T;
      },
      on: () => assert.fail(),
    };
    Object.defineProperty(navigator, 'platform', {
      configurable: true,
      value: mode === 'window' ? 'Win32' : 'Linux x86_64',
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async getDisplayMedia(options: DisplayMediaStreamOptions) {
          requests.push('picker');
          assert.equal(options.audio, false);
          if (mode === 'cancel') throw Error('dismissed');
          return { getVideoTracks: () => [video], getAudioTracks: () => tracks, removeTrack: () => tracks.pop() };
        },
      },
    });
    t.after(() => {
      Reflect.deleteProperty(navigator, 'platform');
      Reflect.deleteProperty(navigator, 'mediaDevices');
    });
    const controller = new AbortController();
    const notices: string[] = [];
    const pick = shareDisplay(
      limits,
      controller.signal,
      main,
      true,
      (msg) => notices.push(msg),
      (kind) => assert.equal(kind, mode === 'window' ? 'window' : 'screen'),
      undefined,
      { frame: 'call', x: 120, y: 330 },
    );
    if (mode === 'cancel') await assert.rejects(pick, ShareCancelled);
    else {
      assert.equal((await pick).getAudioTracks().length, 0);
      assert.equal(stopped, true);
      assert.match(notices[0], /video only/);
      video.dispatchEvent(new Event('ended'));
    }
    controller.abort();
    assert.deepEqual(
      requests,
      mode === 'portal'
        ? ['prepareSharePicker', 'picker', 'startLinuxAudio', 'stopLinuxAudio']
        : mode === 'cancel'
          ? ['prepareSharePicker', 'picker', 'finishSharePicker']
          : ['prepareSharePicker', 'picker', 'finishSharePicker', 'stopWindowsShare'],
    );
  });
}

it('silences failed native audio without ending Chime video or leaving the audio badge on', (t) => {
  const listeners = new Map<string, (data: unknown) => void>();
  const main: PluginChannel = {
    call: async () => assert.fail(),
    on: (name, handler) => {
      listeners.set(name, handler);
      return () => {
        listeners.delete(name);
      };
    },
  };
  const stop = t.mock.fn();
  class Generator extends EventTarget {
    enabled = true;
    writable = new WritableStream();
    stop = stop;
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { MediaStreamTrackGenerator: Generator } });
  const controller = new AbortController();
  t.after(() => {
    controller.abort();
    Reflect.deleteProperty(globalThis, 'window');
  });
  const notices: string[] = [];
  const track = nativeAudio(main, 'test', 48000, controller.signal, (message) => notices.push(message));
  const ended = t.mock.fn();
  const lost = t.mock.fn();
  track.addEventListener('ended', ended);
  track.addEventListener(SHARE_AUDIO_LOST, lost);
  const failed = listeners.get('shareAudioEnded:test')!;
  failed(null);
  failed(null);
  listeners.get('shareAudio:test')?.(new Uint8Array(4));
  assert.equal(track.enabled, false);
  assert.equal(lost.mock.callCount(), 1);
  assert.equal(ended.mock.callCount(), 0);
  assert.equal(stop.mock.callCount(), 0);
  assert.deepEqual(notices, ['Screen audio stopped. Video sharing is still on.']);
  controller.abort();
  assert.equal(stop.mock.callCount(), 1);
  assert.equal(listeners.size, 0);
});
