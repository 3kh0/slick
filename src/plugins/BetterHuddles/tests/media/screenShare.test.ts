import assert from 'node:assert/strict';
import { it } from 'node:test';
import ReceiveVideoInputTask from 'amazon-chime-sdk-js/build/task/ReceiveVideoInputTask.js';
import { cjsDefault } from '../../media/cjsDefault.ts';
import { captureScreen, screenShare, shareConstraints } from '../../media/screenShare.ts';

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
it('caps sharing at both the preferred quality and the meeting limits', () => {
  const high = { videoWidth: 3840, videoHeight: 2160, videoFrameRate: 60 };
  assert.deepEqual(shareConstraints(high), { width: { max: 3840 }, height: { max: 2160 }, frameRate: { max: 30 } });
  assert.deepEqual(shareConstraints(high, { shareResolution: '1080', shareFrameRate: '30' }), {
    width: { max: 1920 },
    height: { max: 1080 },
    frameRate: { max: 30 },
  });
  assert.deepEqual(
    shareConstraints(
      { videoWidth: 960, videoHeight: 540, videoFrameRate: 10 },
      { shareResolution: '720', shareFrameRate: '15' },
    ),
    { width: { max: 960 }, height: { max: 540 }, frameRate: { max: 10 } },
  );
});
it('preserves the selected frame rate and resolution when Chime publishes again', async (t) => {
  const { stream, calls } = source();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getDisplayMedia: async (options: DisplayMediaStreamOptions) => {
        assert.deepEqual(options.video, { width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 15 } });
        return stream;
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });
  const selected = await captureScreen(limits, false, false, { shareResolution: '720', shareFrameRate: '15' });
  await publish(selected);
  await publish(selected);
  assert.deepEqual(calls, []);
});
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
        assert.deepEqual(options.video, { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 30 } });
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
