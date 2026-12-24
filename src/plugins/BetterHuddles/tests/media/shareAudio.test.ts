import { it } from 'node:test';
import assert from 'node:assert/strict';
import type { PluginChannel } from '../../../../app/bridge.ts';
import { shareDisplay } from '../../media/shareAudio.ts';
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
