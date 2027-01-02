import assert from 'node:assert/strict';
import { it } from 'node:test';
import { audioDeviceKind, createSendingWatch } from '../../media/sendingWatch.ts';

it('reports after five silent seconds, and again once audio is back', () => {
  const changes: boolean[] = [];
  const { sent } = createSendingWatch((stalled) => changes.push(stalled));
  for (const packets of [50, 0, 0, 0, 0, NaN, 50]) sent(packets, false);
  assert.deepEqual(changes, []);
  for (let i = 0; i < 8; i++) sent(0, false);
  assert.deepEqual(changes, [true]);
  sent(40, false);
  assert.deepEqual(changes, [true, false]);
});

it('waits for the connection to be back before counting', () => {
  const changes: boolean[] = [];
  const { sent } = createSendingWatch((stalled) => changes.push(stalled));
  for (let i = 0; i < 20; i++) sent(0, true);
  for (let i = 0; i < 4; i++) sent(0, false);
  assert.deepEqual(changes, []);
  sent(0, false);
  assert.deepEqual(changes, [true]);
});

it('names the kind of device, never the device', () => {
  assert.equal(audioDeviceKind('Default - Avery’s AirPods Pro'), 'Bluetooth');
  assert.equal(audioDeviceKind('MacBook Pro Microphone (Built-in)'), 'built-in');
  assert.equal(audioDeviceKind(''), 'unknown');
});
