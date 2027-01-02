import assert from 'node:assert/strict';
import { it } from 'node:test';
// Node can only load the SDK's circular files from its index.
import 'amazon-chime-sdk-js';
import { NoOpLogger, VideoPriorityBasedPolicy } from '../../media/chimeSdk.ts';
import { steerDownlink } from '../../media/chimeVideo.ts';
import type { AudioVideoFacade, AudioVideoObserver } from '../../media/chimeSdk.ts';

it('keeps its choice of videos when Chime starts over', () => {
  Object.assign(globalThis, { window: { devicePixelRatio: 1 } });
  const policy = new VideoPriorityBasedPolicy(new NoOpLogger());
  let observer: AudioVideoObserver = {};
  const audioVideo = { addObserver: (added: AudioVideoObserver) => (observer = added) } as unknown as AudioVideoFacade;
  const steer = steerDownlink(audioVideo, policy);
  const chosen = () => {
    const { videoPreferences } = policy as unknown as { videoPreferences?: Iterable<object> };
    return (
      videoPreferences &&
      [...videoPreferences].map((each) => {
        const { attendeeId, targetSize } = each as { attendeeId: string; targetSize: number };
        return [attendeeId, targetSize];
      })
    );
  };

  policy.reset();
  assert.equal(chosen(), undefined);
  const source = (attendeeId: string) => ({ attendee: { attendeeId, externalUserId: attendeeId } });
  observer.remoteVideoSourcesDidChange!([source('A'), source('B#content')]);
  steer.setVideoDisplayHeight(200);
  const before = chosen();
  assert.equal(before?.length, 2);
  policy.reset();
  assert.deepEqual(chosen(), before);
  steer.setAudioOnly(true);
  policy.reset();
  assert.deepEqual(chosen(), []);
});
