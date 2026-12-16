import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAudioDeviceControls, restoreAudioOutput } from '../../media/audioDevices.ts';
import type { AudioVideoFacade } from '../../media/chimeSdk.ts';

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
