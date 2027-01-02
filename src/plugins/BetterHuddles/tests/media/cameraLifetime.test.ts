import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { startVideoPipeline } from '../../media/shaderVideo.ts';
import type { VideoPlan } from '../../media/videoEffects.ts';

const plan: VideoPlan = { camera: true, deviceId: 'usb', effect: null, background: { kind: 'none' } };

function camera(t: TestContext) {
  const pending = Promise.withResolvers<MediaStream>();
  const controller = new AbortController();
  const stop = t.mock.fn();
  const getUserMedia = t.mock.fn(() => pending.promise);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  t.after(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });
  const grant = () => pending.resolve({ getTracks: () => [{ stop }] } as unknown as MediaStream);
  return { controller, getUserMedia, stop, grant, pending };
}

it('releases a camera granted after its preview was closed', async (t) => {
  const { controller, stop, grant } = camera(t);
  const opening = startVideoPipeline(plan, {}, controller.signal);
  controller.abort();
  grant();
  await assert.rejects(opening, { name: 'AbortError' });
  assert.equal(stop.mock.callCount(), 1);
});

it('does not open the default camera when a disconnected device reports failure after leave', async (t) => {
  const { controller, getUserMedia, pending } = camera(t);
  const opening = startVideoPipeline(plan, {}, controller.signal);
  controller.abort();
  pending.reject(new DOMException('Gone', 'NotFoundError'));
  await assert.rejects(opening, { name: 'AbortError' });
  assert.equal(getUserMedia.mock.callCount(), 1);
});

it('releases the camera immediately on leave and refuses a queued replacement', async (t) => {
  const { controller, getUserMedia, stop, grant } = camera(t);
  const opening = startVideoPipeline(plan, {}, controller.signal);
  grant();
  await opening;
  controller.abort();
  assert.equal(stop.mock.callCount(), 1);
  await assert.rejects(startVideoPipeline(plan, {}, controller.signal), { name: 'AbortError' });
  assert.equal(getUserMedia.mock.callCount(), 1);
});
