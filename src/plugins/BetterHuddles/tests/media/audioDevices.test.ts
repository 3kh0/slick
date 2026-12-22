import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAudioDeviceControls, restoreAudioOutput, type NoiseSuppressor } from '../../media/audioDevices.ts';
import type { AudioTransformDevice, AudioVideoFacade } from '../../media/chimeSdk.ts';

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

function fakeStream(id: string) {
  const track = {
    enabled: true,
    stopped: 0,
    stop() {
      this.stopped++;
    },
  };
  return { id, track, getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream & {
    track: typeof track;
  };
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

describe('noise suppression', () => {
  it('wraps the mic in Voice Focus without browser noiseSuppression, and toggles cleanly mid-call', async () => {
    const started: unknown[] = [];
    const constraintsSeen: MediaTrackConstraints[] = [];
    let stoppedSuppressor = 0;
    const transform = { kind: 'vf' } as unknown as AudioTransformDevice;
    const audioVideo = {
      realtimeIsLocalAudioMuted: () => false,
      startAudioInput: async (device: unknown) => void started.push(device),
    } as unknown as AudioVideoFacade;
    const suppressor: NoiseSuppressor = {
      prepare: async () => true,
      wrap: async () => transform,
      stop: async () => void stoppedSuppressor++,
    };
    const streams = [fakeStream('s1'), fakeStream('s2'), fakeStream('s3')];
    const controls = createAudioDeviceControls(audioVideo, {} as HTMLAudioElement, () => false, {
      noiseSuppression: true,
      suppressor,
      capture: async (constraints) => {
        constraintsSeen.push(constraints.audio as MediaTrackConstraints);
        return streams.shift()!;
      },
    });

    await controls.setAudioInput('mic-1');
    assert.equal(constraintsSeen[0].noiseSuppression, false);
    assert.deepEqual(constraintsSeen[0].deviceId, { exact: 'mic-1' });
    assert.equal(started[0], transform);

    await controls.setNoiseSuppression(false);
    assert.equal(constraintsSeen[1].noiseSuppression, false);
    assert.deepEqual(constraintsSeen[1].deviceId, { exact: 'mic-1' });
    assert.equal((started[1] as MediaStream).id, 's2');

    await controls.setNoiseSuppression(true);
    assert.equal(constraintsSeen[2].noiseSuppression, false);
    assert.equal(started[2], transform);

    await controls.stop();
    assert.equal(stoppedSuppressor, 1);
  });

  it('falls back to browser noiseSuppression when Voice Focus is unavailable', async () => {
    const started: unknown[] = [];
    const constraintsSeen: MediaTrackConstraints[] = [];
    const stream = fakeStream('s1');
    const audioVideo = {
      realtimeIsLocalAudioMuted: () => false,
      startAudioInput: async (device: unknown) => void started.push(device),
    } as unknown as AudioVideoFacade;
    const controls = createAudioDeviceControls(audioVideo, {} as HTMLAudioElement, () => false, {
      noiseSuppression: true,
      suppressor: { prepare: async () => false, wrap: async () => undefined, stop: async () => {} },
      capture: async (constraints) => {
        constraintsSeen.push(constraints.audio as MediaTrackConstraints);
        return stream;
      },
    });

    await controls.setAudioInput('default');
    assert.equal(constraintsSeen[0].noiseSuppression, true);
    assert.equal(started[0], stream);
  });

  it('keeps a microphone picked up mid-call usable, even while muted', async () => {
    // Chime mutes the WebAudio destination stream, not the source, so disabling
    // the source track here would leave the mic silent after an unmute.
    const started: unknown[] = [];
    const stream = fakeStream('s1');
    const audioVideo = {
      realtimeIsLocalAudioMuted: () => true,
      startAudioInput: async (device: unknown) => void started.push(device),
    } as unknown as AudioVideoFacade;
    const controls = createAudioDeviceControls(audioVideo, {} as HTMLAudioElement, () => false, {
      capture: async () => stream,
    });

    await controls.setAudioInput('mic-1');
    assert.equal(started[0], stream);
    assert.equal(stream.track.enabled, true);
  });
});
