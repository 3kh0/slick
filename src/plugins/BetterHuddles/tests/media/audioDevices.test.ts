import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createAudioDeviceControls,
  levelFromSamples,
  restoreAudioOutput,
  retainAudioContext,
} from '../../media/audioDevices.ts';
import type { AudioVideoFacade } from '../../media/chimeSdk.ts';
import { VoiceFocusUnavailable, type AudioProcessing, type VoiceFocus } from '../../media/voiceFocus.ts';

interface FakeStream {
  constraints: MediaTrackConstraints;
  stopped: boolean;
  live: boolean;
  getTracks: () => { stop: () => void }[];
  getAudioTracks: () => unknown[];
}

function harness({
  voiceFocusError = null as Error | null,
  startError = null as Error | null,
  failVoiceFocusStart = false,
} = {}) {
  const streams: FakeStream[] = [];
  const started: unknown[] = [];
  const processing: AudioProcessing[] = [];
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const readyPromise = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let ready = false;
  void readyPromise.then(
    () => (ready = true),
    () => {},
  );
  const voiceFocus: VoiceFocus = {
    ready: () => readyPromise,
    isReady: () => ready,
    device: async (stream) => {
      if (voiceFocusError) throw voiceFocusError;
      return { voiceFocus: stream } as never;
    },
    destroy: async () => {},
  };
  const audioVideo = {
    startAudioInput: async (device: unknown) => {
      if (startError) throw startError;
      if (failVoiceFocusStart && (device as { voiceFocus?: unknown }).voiceFocus) {
        for (const stream of streams) stream.live = false;
        throw new Error('AudioWorklet failed');
      }
      started.push(device);
    },
    stopAudioInput: async () => {},
  };
  const capture = async ({ audio }: MediaStreamConstraints) => {
    const stream: FakeStream = {
      constraints: audio as MediaTrackConstraints,
      stopped: false,
      live: true,
      getTracks: () => [{ stop: () => (stream.stopped = true) }],
      getAudioTracks: () => [{ readyState: stream.live ? 'live' : 'ended' }],
    };
    streams.push(stream);
    return stream as unknown as MediaStream;
  };
  const make = (noiseSuppression: 'voiceFocus' | 'browser' | 'off' = 'voiceFocus', withVoiceFocus = true) =>
    createAudioDeviceControls(audioVideo as never, {} as HTMLAudioElement, () => false, {
      noiseSuppression,
      voiceFocus: withVoiceFocus ? voiceFocus : null,
      onProcessing: (next) => processing.push(next),
      capture,
    });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { streams, started, processing, make, resolveReady, rejectReady, settle };
}

describe('listen-only huddles', () => {
  function devices() {
    const changes = new EventTarget();
    const events: string[] = [];
    const tracks: (EventTarget & { enabled: boolean })[] = [];
    let failure = 'NotFoundError';
    const controls = createAudioDeviceControls(
      {
        realtimeMuteLocalAudio: () => events.push('muted'),
        realtimeUnmuteLocalAudio: () => assert.fail('recovery must not unmute'),
        realtimeIsLocalAudioMuted: () => true,
        startAudioInput: async () => {
          events.push('started');
        },
      } as unknown as AudioVideoFacade,
      {} as HTMLAudioElement,
      () => false,
      {
        deviceChanges: changes,
        noiseSuppression: 'browser',
        capture: async () => {
          events.push('capture');
          if (failure) throw new DOMException('capture failed', failure);
          const track = Object.assign(new EventTarget(), { enabled: true });
          tracks.push(track);
          return { getAudioTracks: () => [track] } as unknown as MediaStream;
        },
        onMicUnavailable: (hint) => events.push(hint),
        onMicSelected: (id) => events.push('selected ' + id),
      },
    );
    const change = () => changes.dispatchEvent(new Event('devicechange'));
    return {
      controls,
      events,
      tracks,
      change,
      setFailure: (name: string) => {
        failure = name;
      },
    };
  }

  it('waits through unrelated device changes, recovers once and keeps the source track enabled', async () => {
    const { controls, events, tracks, change, setFailure } = devices();
    await controls.startMicrophone('default');
    assert.deepEqual(events, ['capture', 'muted', 'No microphone was found. Plug one in to talk.']);
    change();
    await new Promise(setImmediate);
    setFailure('');
    change();
    change();
    await new Promise(setImmediate);
    change();
    await new Promise(setImmediate);
    assert.deepEqual(events.slice(3), ['capture', 'capture', 'started', 'selected default']);
    assert.equal(tracks[0].enabled, true);
  });

  it('reports the default mic after unplugging USB and keeps it selected when USB returns', async () => {
    const { controls, events, tracks, change, setFailure } = devices();
    setFailure('');
    await controls.startMicrophone('usb');
    tracks[0].dispatchEvent(new Event('ended'));
    await new Promise(setImmediate);
    change();
    await new Promise(setImmediate);
    assert.deepEqual(
      events.filter((e) => e.startsWith('selected')),
      ['selected usb', 'selected default'],
    );
    assert.equal(tracks.length, 2);
    await controls.stop();
  });

  it('stops retrying when a blocked mic is selected manually or the call ends', async () => {
    const { controls, events, tracks, change, setFailure } = devices();
    setFailure('NotAllowedError');
    await controls.startMicrophone('default');
    assert.match(events[2], /access was blocked/);
    setFailure('');
    await controls.setAudioInput('usb');
    change();
    await new Promise(setImmediate);
    assert.equal(tracks.length, 1);
    assert.equal(events.at(-1), 'selected usb');
    setFailure('NotFoundError');
    tracks[0].dispatchEvent(new Event('ended'));
    await new Promise(setImmediate);
    assert.ok(events.at(-2)?.includes('disconnected'));
    await controls.stop();
    setFailure('');
    change();
    await new Promise(setImmediate);
    assert.equal(tracks.length, 1);
  });
});

describe('microphone noise suppression', () => {
  it('starts on browser suppression, then swaps to Voice Focus once it has loaded', async () => {
    const h = harness();
    const audio = h.make();
    await audio.setAudioInput('mic-1');
    assert.equal(h.streams[0].constraints.noiseSuppression, true);
    assert.deepEqual(h.processing, [{ active: 'browser', fallback: '' }]);

    h.resolveReady();
    await h.settle();
    assert.equal(h.streams[1].constraints.noiseSuppression, false);
    assert.equal(h.streams[1].constraints.echoCancellation, true);
    assert.deepEqual((h.started[1] as { voiceFocus: unknown }).voiceFocus, h.streams[1]);
    assert.deepEqual(h.processing.at(-1), { active: 'voiceFocus', fallback: '' });
  });

  it('stays on browser suppression where Voice Focus is unsupported, and says why', async () => {
    const h = harness();
    const audio = h.make();
    await audio.setAudioInput('default');
    h.rejectReady(new VoiceFocusUnavailable('unsupported', 'no'));
    await h.settle();
    assert.equal(h.started.length, 1);
    assert.deepEqual(h.processing.at(-1), { active: 'browser', fallback: 'unsupported' });
  });

  it('keeps the browser path when the Voice Focus device fails, releasing the mic it opened', async () => {
    const h = harness({ voiceFocusError: new Error('worklet failed') });
    const audio = h.make();
    await audio.setAudioInput('default');
    h.resolveReady();
    await h.settle();
    assert.equal(h.started.length, 1);
    assert.equal(h.streams[1].stopped, true);
    assert.deepEqual(h.processing.at(-1), { active: 'browser', fallback: 'failed' });
  });

  it('reopens the browser path when a failed swap already stopped the previous mic', async () => {
    const h = harness({ failVoiceFocusStart: true });
    const audio = h.make();
    await audio.setAudioInput('default');
    h.resolveReady();
    await h.settle();
    assert.equal(h.started.at(-1), h.streams.at(-1));
    assert.equal(h.streams.at(-1)!.constraints.noiseSuppression, true);
    assert.deepEqual(h.processing.at(-1), { active: 'browser', fallback: 'failed' });
  });

  it('switches modes live, going straight to Voice Focus once it is loaded', async () => {
    const h = harness();
    const audio = h.make();
    await audio.setAudioInput('mic-1');
    h.resolveReady();
    await h.settle();

    await audio.setNoiseSuppression('off');
    assert.equal(h.streams.at(-1)!.constraints.noiseSuppression, false);
    assert.equal(h.started.at(-1), h.streams.at(-1));
    assert.deepEqual(h.processing.at(-1), { active: 'off', fallback: '' });

    await audio.setNoiseSuppression('browser');
    assert.equal(h.streams.at(-1)!.constraints.noiseSuppression, true);

    const opened = h.streams.length;
    await audio.setNoiseSuppression('voiceFocus');
    assert.equal(h.streams.length, opened + 1);
    assert.deepEqual(h.processing.at(-1), { active: 'voiceFocus', fallback: '' });
    assert.deepEqual(h.streams.at(-1)!.constraints.deviceId, { exact: 'mic-1' });
  });

  it('only swaps the newest microphone onto Voice Focus when you switch while it loads', async () => {
    const h = harness();
    const audio = h.make();
    await audio.setAudioInput('mic-1');
    await audio.setAudioInput('mic-2');
    h.resolveReady();
    await h.settle();
    const voiceFocusStreams = h.streams.filter((stream) => stream.constraints.noiseSuppression === false);
    assert.deepEqual(
      voiceFocusStreams.map((stream) => stream.constraints.deviceId),
      [{ exact: 'mic-2' }],
    );
  });

  it('never loads Voice Focus when the setting is off', async () => {
    const h = harness();
    const audio = h.make('off');
    await audio.setAudioInput('default');
    h.resolveReady();
    await h.settle();
    assert.equal(h.started.length, 1);
    assert.deepEqual(h.processing, [{ active: 'off', fallback: '' }]);
  });

  it('reports a failed microphone as a device error and stops the stream it opened', async () => {
    const h = harness({ startError: new Error('NotReadableError') });
    const audio = h.make('browser');
    await assert.rejects(audio.setAudioInput('mic-1'));
    assert.equal(h.streams[0].stopped, true);
  });
});

describe('levelFromSamples', () => {
  it('maps silence to 0 and a full-scale signal to 1', () => {
    assert.equal(levelFromSamples(new Float32Array(128)), 0);
    assert.equal(levelFromSamples(new Float32Array(128).fill(1)), 1);
    const quiet = levelFromSamples(new Float32Array(128).fill(0.01));
    assert.ok(quiet > 0.2 && quiet < 0.5, `quiet speech level was ${quiet}`);
  });
});

function rejectingSpeaker() {
  const chosen: (string | null)[] = [];
  const audioVideo = {
    listAudioOutputDevices: async () => [{ deviceId: 'speakers' }],
    chooseAudioOutput: async (id: string | null) => void chosen.push(id),
  } as unknown as AudioVideoFacade;
  const output = {
    setSinkId: async () => {
      throw new DOMException('The object can not be found here.', 'NotFoundError');
    },
  } as unknown as HTMLAudioElement;
  return { chosen, controls: createAudioDeviceControls(audioVideo, output, () => false) };
}

describe('speaker the browser lists but refuses', () => {
  it('does not stop a join, and leaves the default speaker in place', async () => {
    const { chosen, controls } = rejectingSpeaker();
    const warnings: string[] = [];
    await restoreAudioOutput(controls.setAudioOutput, 'speakers', (message) => warnings.push(message));
    assert.deepEqual(chosen, []);
    assert.match(warnings.join(), /NotFoundError: The object can not be found here/);
  });

  it('still reports the error when picked during a call', async () => {
    await assert.rejects(rejectingSpeaker().controls.setAudioOutput('speakers'), { name: 'NotFoundError' });
  });
});

it('keeps the shared microphone graph alive when a cancelled join finishes after its replacement', () => {
  let closed = 0;
  const close = () => closed++;
  const cancelled = retainAudioContext(close);
  const replacement = retainAudioContext(close);
  cancelled();
  cancelled();
  assert.equal(closed, 0);
  replacement();
  assert.equal(closed, 1);
  const next = retainAudioContext(close);
  next();
  assert.equal(closed, 2);
});
