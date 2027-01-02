// Leaving while audio connects: whichever step is in progress, the microphone must stop and never unmute.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { slickSharedAlias } from '../../../../../scripts/lib/plugin.ts';
import type { MediaSession, MediaSessionOptions } from '../../media/mediaSession.ts';

const MEDIA = path.join(import.meta.dirname, '..', '..', 'media');
const STEPS = ['enumerateDevices', 'getUserMedia', 'startAudioInput', 'bindAudioElement', 'start'];

let code = '';
before(async () => {
  const names = [
    ...readFileSync(path.join(MEDIA, 'chimeMedia.ts'), 'utf8')
      .split("from './chimeSdk.ts'")[0]
      .matchAll(/^ {2}(?!type )(\w+),$/gm),
  ].map((match) => match[1]);
  const result = await build({
    entryPoints: [path.join(MEDIA, 'chimeMedia.ts')],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    globalName: 'result',
    target: 'es2022',
    logLevel: 'silent',
    plugins: [
      slickSharedAlias,
      {
        name: 'fake-chime',
        setup(bundle) {
          bundle.onLoad({ filter: /chimeSdk\.ts$/ }, () => ({ contents: `export const { ${names} } = sdk;` }));
          bundle.onLoad({ filter: /chimeVideo\.ts$/ }, () => ({
            contents: 'export const createChimeVideoControls = () => ({ stop: async () => {} });',
          }));
        },
      },
    ],
  });
  code = result.outputFiles[0].text;
});

function connect(held = '') {
  const calls: string[] = [];
  const gate = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  const step = async (name: string) => {
    calls.push(name);
    if (name !== held) return;
    reached.resolve();
    await gate.promise;
  };
  const track = {
    readyState: 'live',
    addEventListener() {},
    stop() {
      track.readyState = 'ended';
    },
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const observers = new Set<{ audioVideoDidStart?: () => void; audioVideoDidStop?: (status: unknown) => void }>();
  const methods: Record<string, unknown> = {
    addObserver: (observer: object) => observers.add(observer),
    removeObserver: (observer: object) => observers.delete(observer),
    listAudioOutputDevices: async () => [],
    startAudioInput: () => step('startAudioInput'),
    bindAudioElement: () => step('bindAudioElement'),
    start: (options?: { signalingOnly?: boolean }) =>
      options?.signalingOnly
        ? void calls.push('dial')
        : void step('start').then(() => observers.forEach((observer) => observer.audioVideoDidStart?.())),
    transcriptionController: undefined,
  };
  const audioVideo = new Proxy(methods, {
    get: (target, name: string) => (name in target ? target[name] : () => void calls.push(name)),
  });
  class Fake {
    audioVideo = audioVideo;
    credentials = { attendeeId: 'me' };
    meetingFeatures = {};
    async destroy() {
      calls.push('destroy');
    }
    urls = {};
    hasChromiumWebRTC() {
      return true;
    }
    name() {
      return 'chrome';
    }
    static closeAudioContext() {
      calls.push('closeAudioContext');
    }
    static fullbandSpeechMono() {}
    static vp8() {}
    static h264ConstrainedBaselineProfile() {}
  }
  const sdk = new Proxy({}, { get: () => Fake });
  const navigator = {
    userAgent: '',
    hardwareConcurrency: 8,
    mediaDevices: {
      addEventListener() {},
      removeEventListener() {},
      enumerateDevices: () => step('enumerateDevices').then(() => []),
      getUserMedia: () => step('getUserMedia').then(() => stream),
    },
  };
  class Audio {
    async setSinkId() {}
  }
  const localStorage = { getItem: () => null };
  const context = vm.createContext({
    localStorage,
    console,
    setTimeout,
    setInterval,
    clearInterval,
    clearTimeout,
    TextEncoder,
    TextDecoder,
    navigator,
    window: { addEventListener() {}, removeEventListener() {} },
    Audio,
    sdk,
  });
  vm.runInContext(code, context);
  const controller = new AbortController();
  const callbacks = new Proxy({}, { get: (_, name: string) => () => void calls.push(name) });
  const session: Promise<MediaSession> = context.result.createChimeMediaSession({
    credentials: { meeting: {}, attendee: {} },
    callbacks,
    noiseSuppression: 'browser',
    roomId: 'R1',
    localUserId: 'U1',
    signal: controller.signal,
  } as Partial<MediaSessionOptions>);
  const hangUp = () => observers.forEach((observer) => observer.audioVideoDidStop?.({ statusCode: () => 0 }));
  return { calls, controller, gate, hangUp, reached: reached.promise, session, track };
}

describe('leaving while audio connects', () => {
  it('connects and unmutes when nobody leaves', async () => {
    const { calls, hangUp, session, track } = connect();
    const media = await session;
    for (const name of STEPS) assert.ok(calls.includes(name), name);
    assert.ok(calls.indexOf('dial') < calls.indexOf('enumerateDevices'));
    assert.ok(calls.includes('realtimeUnmuteLocalAudio'));
    await Promise.all([media.stop(), media.stop()]);
    assert.equal(calls.filter((name) => name === 'stopAudioInput').length, 1);
    assert.equal(track.readyState, 'live', 'Chime stops a stream it was handed');
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(calls.includes('destroy'), false, 'Chime is still hanging up');
    hangUp();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(calls.filter((name) => name === 'destroy').length, 1);
  });

  for (const held of STEPS) {
    it(`gives up during ${held} without waiting for it`, async () => {
      const { calls, controller, gate, reached, session, track } = connect(held);
      await reached;
      controller.abort();
      await assert.rejects(session, { name: 'AbortError' });
      assert.ok(calls.includes('stopAudioInput'));
      gate.resolve();
      await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(calls.includes('realtimeUnmuteLocalAudio'), false);
      assert.equal(calls.includes('onMicUnavailable'), false);
      assert.equal(calls.filter((name) => name === 'closeAudioContext').length, 1);
      assert.equal(calls.includes('destroy'), held !== 'start');
      if (held === 'getUserMedia' || held === 'startAudioInput') assert.equal(track.readyState, 'ended');
      for (const later of STEPS.slice(STEPS.indexOf(held) + 1)) assert.equal(calls.includes(later), false, later);
    });
  }
});
