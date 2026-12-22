import assert from 'node:assert/strict';
import { it } from 'node:test';
import ReceiveVideoInputTask from 'amazon-chime-sdk-js/build/task/ReceiveVideoInputTask.js';
import { cjsDefault } from '../../media/cjsDefault.ts';
import { captureScreen, screenShare } from '../../media/screenShare.ts';

function source() {
  const calls: MediaTrackConstraints[] = [];
  let stopped = false;
  const track = {
    getSettings: () => ({ width: 1920, height: 1080, frameRate: 15 }),
    applyConstraints: async (constraints: MediaTrackConstraints) => {
      calls.push(constraints);
    },
    stop: () => {
      stopped = true;
    },
  };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, calls, stopped: () => stopped };
}

const limits = { videoWidth: 1920, videoHeight: 1080, videoFrameRate: 30 };
async function publish(stream: MediaStream) {
  const task = new (cjsDefault(ReceiveVideoInputTask))({
    logger: { info() {} },
    videoTileController: { hasStartedLocalVideoTile: () => true, getLocalVideoTile: () => ({ bindVideoStream() {} }) },
    videoUplinkBandwidthPolicy: { chooseCaptureAndEncodeParameters: () => ({}) },
    mediaStreamBroker: { acquireVideoInputStream: async () => stream },
    meetingSessionConfiguration: {
      credentials: { attendeeId: 'A#content' },
      meetingFeatures: { contentMaxResolution: limits },
    },
    audioVideoController: { configuration: { credentials: {} } },
    videoDeviceInformation: {},
  } as never);
  await task.run();
}
it('sets limits in the first picker and prevents Chime restarting a macOS picker track on publish or resubscribe', async (t) => {
  let picks = 0;
  const { stream, calls } = source();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getDisplayMedia: async (options: DisplayMediaStreamOptions) => {
        picks++;
        assert.deepEqual(options.video, { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } });
        return stream;
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });
  await publish(stream);
  assert.equal(calls.length, 1);
  const selected = await captureScreen(limits, false, true);
  await publish(selected);
  await publish(selected);
  assert.equal(picks, 1);
  assert.equal(calls.length, 1);
  await selected.getVideoTracks()[0].applyConstraints({ height: { max: 720 } });
  assert.equal(calls.length, 2);
});
it('coalesces pending picks and discards selection after leaving', async () => {
  const { stream, stopped } = source();
  let picks = 0;
  const share = screenShare(
    { startContentShare: async () => assert.fail(), stopContentShare: () => assert.fail() },
    async () => {
      picks++;
      return stream;
    },
    () => assert.fail(),
  );
  const requests = [share.set(true), share.set(true)];
  share.close();
  await Promise.all(requests);
  assert.equal(picks, 1);
  assert.equal(stopped(), true);
});
it('releases a failed capture and allows another pick after cancellation or a system stop', async () => {
  let count = 0;
  const a = source(),
    b = source();
  let ended = 0;
  const share = screenShare(
    {
      startContentShare: async (s) => {
        if (s === a.stream) throw Error('publish');
      },
      stopContentShare() {},
    },
    async () => {
      if (!count++) throw Error('cancelled');
      return count === 2 ? a.stream : b.stream;
    },
    () => {
      ended++;
    },
  );
  await assert.rejects(share.set(true), /cancelled/);
  await assert.rejects(share.set(true), /publish/);
  assert.ok(a.stopped());
  await share.set(true);
  share.didStop();
  share.didStop();
  assert.equal(ended, 1);
  assert.ok(b.stopped());
});
