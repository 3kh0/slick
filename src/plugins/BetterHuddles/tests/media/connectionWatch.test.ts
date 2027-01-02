import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, mock } from 'node:test';
import { createConnectionWatch, receivedBytes } from '../../media/connectionWatch.ts';

let changes: boolean[];
let watch: ReturnType<typeof createConnectionWatch>;
let total: number;
let reconnects: number;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  changes = [];
  total = 0;
  reconnects = 0;
  watch = createConnectionWatch(
    (interrupted) => changes.push(interrupted),
    () => reconnects++,
  );
});
afterEach(() => mock.timers.reset());

/** One report a second, with or without new data. */
function seconds(count: number, data: boolean) {
  for (let i = 0; i < count; i++) {
    mock.timers.tick(1000);
    if (data) total += 500;
    watch.received(total);
  }
}

it('says so about a second after the network goes, and clears once data is back', () => {
  seconds(5, true);
  watch.offline();
  mock.timers.tick(999);
  assert.deepEqual(changes, []);
  mock.timers.tick(1);
  assert.deepEqual(changes, [true]);
  seconds(10, false);
  watch.online();
  assert.deepEqual(changes, [true]);
  seconds(1, true);
  assert.deepEqual(changes, [true, false]);
});

it('notices silence when the browser still thinks it is online', () => {
  seconds(5, true);
  seconds(1, false);
  assert.deepEqual(changes, []);
  seconds(1, false);
  assert.deepEqual(changes, [true]);
  seconds(1, true);
  assert.deepEqual(changes, [true, false]);
});

it('ignores a blip, silence before any data, and the browser being wrong', () => {
  seconds(5, false);
  seconds(3, true);
  watch.offline();
  mock.timers.tick(500);
  watch.online();
  mock.timers.tick(5000);
  assert.deepEqual(changes, []);
  watch.offline();
  mock.timers.tick(1000);
  seconds(2, true);
  assert.deepEqual(changes, [true]);
  seconds(1, true);
  assert.deepEqual(changes, [true, false]);
});

it('stays up while Chime starts a new connection, until that one works', () => {
  seconds(5, true);
  seconds(3, false);
  watch.restarting();
  seconds(3, true);
  assert.deepEqual(changes, [true]);
  watch.started();
  assert.deepEqual(changes, [true, false]);
  seconds(4, false);
  assert.deepEqual(changes, [true, false]);
});

it('adds up every connection in use', () => {
  const stats = [
    { type: 'candidate-pair', bytesReceived: 5 },
    { type: 'candidate-pair', bytesReceived: 7 },
    { type: 'inbound-rtp', bytesReceived: 100 },
  ];
  assert.equal(receivedBytes(stats), 12);
  assert.equal(receivedBytes([{ type: 'inbound-rtp', bytesReceived: 100 }]), undefined);
});

it('reconnects once the network is back, unless the call picks itself up', () => {
  seconds(3, true);
  watch.offline();
  seconds(5, false);
  watch.online();
  seconds(2, false);
  assert.equal(reconnects, 0);
  seconds(1, false);
  assert.equal(reconnects, 1);

  watch.offline();
  watch.online();
  seconds(3, true);
  watch.offline();
  watch.online();
  watch.restarting();
  seconds(5, false);
  watch.started();
  watch.online();
  seconds(5, false);
  assert.equal(reconnects, 1);
});
