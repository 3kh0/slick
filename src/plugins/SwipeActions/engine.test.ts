import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSwipeEngine, DEFAULT_TUNING, shapeTravel, type Tuning } from './engine.ts';

type Wheel = { deltaX: number; deltaY: number; deltaMode: number; shiftKey: boolean; cancelable: boolean };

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
  const send = (deltas: [number, number][], ms = 8) => {
    for (const [deltaX, deltaY] of deltas) {
      clock += ms;
      const event: Wheel & { preventDefault(): void; target: null } = {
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
  return { engine, log, send, pause, prevented: () => prevented };
}

test('a drag past the line arms once and runs on the idle gap', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send(Array.from({ length: 20 }, () => [-6, 0]));
  assert.deepEqual(h.log, ['start', 'haptic']);
  h.pause(200);
  t.mock.timers.tick(200);
  assert.deepEqual(h.log, ['start', 'haptic', 'commit 1 release', 'end true']);
});

test('letting go short of the line runs nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ flingVelocity: 0 });
  h.send(Array.from({ length: 8 }, () => [5, 0]));
  h.pause(200);
  t.mock.timers.tick(200);
  assert.deepEqual(h.log, ['start', 'end false']);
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
