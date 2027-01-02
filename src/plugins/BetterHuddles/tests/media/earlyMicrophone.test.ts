import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openMicrophoneEarly } from '../../media/earlyMicrophone.ts';
import { micConstraints } from '../../media/voiceFocus.ts';

function setup({ error }: { error?: Error } = {}) {
  const opened: { constraints: MediaStreamConstraints; track: { readyState: string; stop: () => void } }[] = [];
  const devices = {
    enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'usb' }] as MediaDeviceInfo[],
    getUserMedia: async (constraints?: MediaStreamConstraints) => {
      const track = { readyState: 'live', stop: () => void (track.readyState = 'ended') };
      opened.push({ constraints: constraints!, track });
      if (error && (error.name === 'NotAllowedError' || opened.length === 1)) throw error;
      return { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
    },
  };
  return { devices, opened };
}
const wants = (id: string) => ({ audio: micConstraints(id, 'browser', true), video: false });
const settle = () => new Promise((resolve) => setTimeout(resolve, 1));

describe('openMicrophoneEarly', () => {
  it('hands the call the stream it opened, once', async () => {
    const { devices, opened } = setup();
    const mic = openMicrophoneEarly({ audioInputId: 'usb' }, devices);
    const stream = await mic.capture(wants('usb'));
    assert.equal(opened.length, 1);
    mic.stop();
    await settle();
    assert.equal(opened[0].track.readyState, 'live', 'the call owns it now');
    assert.notEqual(await mic.capture(wants('usb')), stream);
    assert.equal(opened.length, 2);
  });

  it('opens the default microphone when the saved one is gone', async () => {
    const { devices, opened } = setup();
    await openMicrophoneEarly({ audioInputId: 'unplugged' }, devices).capture(wants('default'));
    assert.equal(opened.length, 1);
  });

  it('turns off a stream that no longer fits and opens the right one', async () => {
    const { devices, opened } = setup();
    await openMicrophoneEarly({}, devices).capture(wants('usb'));
    await settle();
    assert.deepEqual(
      opened.map(({ track }) => track.readyState),
      ['ended', 'live'],
    );
  });

  it('turns the microphone off when you leave or the join fails', async () => {
    const controller = new AbortController();
    for (const end of [() => controller.abort(), undefined]) {
      const { devices, opened } = setup();
      const mic = openMicrophoneEarly({ signal: controller.signal }, devices);
      await settle();
      (end ?? mic.stop)();
      await settle();
      assert.equal(opened[0].track.readyState, 'ended');
    }
  });

  it('never opens it if you left first', async () => {
    const { devices, opened } = setup();
    openMicrophoneEarly({}, devices).stop();
    await settle();
    assert.equal(opened.length, 0);
  });

  it('tries again if the microphone was still busy', async () => {
    const { devices, opened } = setup({ error: new DOMException('in use', 'NotReadableError') });
    await openMicrophoneEarly({}, devices).capture(wants('default'));
    assert.deepEqual(
      opened.map(({ track }) => track.readyState),
      ['live', 'live'],
    );
  });

  it('passes on a refusal without asking twice', async () => {
    const { devices, opened } = setup({ error: new DOMException('no', 'NotAllowedError') });
    await assert.rejects(openMicrophoneEarly({}, devices).capture(wants('default')), { name: 'NotAllowedError' });
    assert.equal(opened.length, 1);
  });
});
