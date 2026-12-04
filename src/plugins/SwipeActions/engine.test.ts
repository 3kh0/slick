import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSwipeEngine, DEFAULT_TUNING, shapeTravel, type Tuning } from './engine.ts';

type Wheel = {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
  cancelable: boolean;
  timeStamp?: number;
};

function harness(tuning: Partial<Tuning> = {}) {
  let clock = 0;
  const log: string[] = [];
  let prevented = 0;
  const row = {} as HTMLElement;
  const engine = createSwipeEngine({
    tuning: () => ({ ...DEFAULT_TUNING, ...tuning }),
    now: () => clock,
    findRow: () => row,
    sides: () => ({ 1: true, [-1]: true }),
    haptic: () => log.push('haptic'),
    onStart: () => log.push('start'),
    onMove: () => {},
    onCommit: (_row, side, how) => log.push(`commit ${side} ${how}`),
    onEnd: (_row, committed) => log.push(`end ${committed}`),
  });
  /** Wheel events `ms` apart; deltaX is what macOS sends with natural scrolling (fingers right: negative). */
  const send = (deltas: [number, number][], ms = 8, stampedFrom?: number) => {
    for (const [i, [deltaX, deltaY]] of deltas.entries()) {
      clock += ms;
      const event: Wheel & { preventDefault(): void; target: null } = {
        timeStamp: stampedFrom === undefined ? undefined : stampedFrom + i * ms,
        deltaX,
        deltaY,
        deltaMode: 0,
        shiftKey: false,
        cancelable: true,
        target: null,
        preventDefault: () => prevented++,
      };
      engine.onWheel(event as unknown as WheelEvent);
    }
  };
  const pause = (ms: number) => (clock += ms);
  return { engine, log, send, pause, now: () => clock, prevented: () => prevented };
}

test('a drag past the line arms once and runs once the fingers have rested', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send(Array.from({ length: 20 }, () => [-6, 0]));
  assert.deepEqual(h.log, ['start', 'haptic']);
  h.pause(200);
  t.mock.timers.tick(200);
  assert.deepEqual(h.log, ['start', 'haptic'], 'a short rest is not a lift');
  h.pause(200);
  t.mock.timers.tick(200);
  assert.deepEqual(h.log, ['start', 'haptic', 'commit 1 release', 'end true']);
});

test('resting past the line and then backing out runs nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ flingVelocity: 0 });
  h.send(Array.from({ length: 20 }, () => [-6, 0]));
  h.pause(200);
  t.mock.timers.tick(200);
  h.send(Array.from({ length: 12 }, () => [6, 0]));
  h.pause(400);
  t.mock.timers.tick(400);
  assert.deepEqual(h.log, ['start', 'haptic', 'end false']);
});

test('momentum dying out past the line runs right away', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send([...Array.from({ length: 20 }, (): [number, number] => [-6, 0]), [-2, 0], [-2, 0], [-1, 0]]);
  h.pause(150);
  t.mock.timers.tick(150);
  assert.deepEqual(h.log, ['start', 'haptic', 'commit 1 release', 'end true']);
});

test('letting go short of the line runs nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ flingVelocity: 0 });
  h.send(Array.from({ length: 8 }, () => [5, 0]));
  h.pause(400);
  t.mock.timers.tick(400);
  assert.deepEqual(h.log, ['start', 'end false']);
});

test('sliding back below the line cancels, even when the slide back slows down', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send(Array.from({ length: 20 }, () => [-6, 0]));
  h.send([8, 14, 13, 11, 9, 7].map((d): [number, number] => [d, 0]));
  h.pause(200);
  t.mock.timers.tick(200);
  assert.deepEqual(h.log, ['start', 'haptic', 'end false']);
});

test('pulling back from the furthest point disarms, even past the line, and pushing out re-arms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send(Array.from({ length: 30 }, () => [-6, 0]));
  h.send(Array.from({ length: 20 }, () => [3, 0]));
  h.pause(400);
  t.mock.timers.tick(400);
  assert.deepEqual(h.log, ['start', 'haptic', 'end false']);

  const again = harness();
  again.send(Array.from({ length: 30 }, () => [-6, 0]));
  again.send(Array.from({ length: 20 }, () => [3, 0]));
  again.send(Array.from({ length: 20 }, () => [-3, 0]));
  again.pause(400);
  t.mock.timers.tick(400);
  assert.deepEqual(again.log, ['start', 'haptic', 'haptic', 'commit 1 release', 'end true']);
});

test('lifting off while sliding back cancels, even past the line', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send(Array.from({ length: 30 }, () => [-6, 0]));
  h.send([14, 13, 11, 9, 7].map((d): [number, number] => [d, 0]));
  h.pause(200);
  t.mock.timers.tick(200);
  assert.deepEqual(h.log, ['start', 'haptic', 'end false']);
});

test('momentum after a quick flick is read as the lift and swallowed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  const momentum = [40, 37, 35, 33, 31, 29, 28, 26, 25];
  h.send([[-10, 0], [-30, 0], [-45, 0], ...momentum.map((d): [number, number] => [-d, 0])]);
  assert.ok(h.log.includes('commit 1 release') || h.log.includes('commit 1 fling'), h.log.join(','));
  const before = h.log.length;
  h.send(Array.from({ length: 10 }, () => [-20, 0]));
  assert.equal(h.log.length, before, 'coasting events start nothing new');
});

test('a vertical scroll is left alone', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send(Array.from({ length: 10 }, () => [0, 12]));
  assert.deepEqual(h.log, []);
  assert.equal(h.prevented(), 0);
});

test('a mouse wheel notch is never a swipe', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send([[-120, 0]]);
  assert.deepEqual(h.log, []);
});

test('threshold mode runs while the fingers are still down', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ commit: 'threshold' });
  h.send(Array.from({ length: 20 }, () => [6, 0]));
  assert.deepEqual(h.log.slice(0, 3), ['start', 'haptic', 'commit -1 threshold']);
});

test('shapeTravel follows the fingers to the line, then resists', () => {
  assert.equal(shapeTravel(50, DEFAULT_TUNING), 50);
  assert.equal(shapeTravel(-90, DEFAULT_TUNING), -90);
  assert.equal(shapeTravel(130, DEFAULT_TUNING), 110);
  assert.ok(shapeTravel(10_000, DEFAULT_TUNING) < DEFAULT_TUNING.maxTravelPx + 40);
});

test('a vertical scroll straight after a swipe is not swallowed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ commit: 'threshold' });
  h.send([...Array.from({ length: 20 }, (): [number, number] => [-6, 0]), [-2, 0], [-1, 0]]);
  assert.ok(h.log.includes('commit 1 threshold'));
  const blocked = h.prevented();
  h.send(Array.from({ length: 6 }, () => [0, 8]));
  assert.equal(h.prevented(), blocked);
});

test('momentum held up behind a slow render starts no new swipe', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ commit: 'threshold' });
  h.send(
    Array.from({ length: 20 }, () => [-6, 0]),
    8,
    1000,
  );
  assert.ok(h.log.includes('commit 1 threshold'));
  const stamp = 1000 + 20 * 8;
  // The main thread was busy for 300 ms; the queued momentum still carries its real timestamps.
  h.pause(300);
  t.mock.timers.tick(300);
  const before = h.log.length;
  h.send(
    Array.from({ length: 30 }, () => [-6, 0]),
    1,
    stamp,
  );
  assert.equal(h.log.length, before, h.log.join(','));
});
