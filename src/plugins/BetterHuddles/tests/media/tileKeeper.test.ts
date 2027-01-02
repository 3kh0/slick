import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, mock } from 'node:test';
import { createTileTracker, type VideoTile } from '../../media/mediaSession.ts';
import { createTileKeeper } from '../../media/tileKeeper.ts';

const tile = (tileId: number, attendeeId: string, { isContent = false, isLocal = false } = {}): VideoTile => ({
  tileId,
  userId: `user-${attendeeId}`,
  attendeeId,
  isLocal,
  isContent,
});

let shown: number[];
let paused: number[];
let bound: [number, unknown][];
let keeper: ReturnType<typeof createTileKeeper>;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
  shown = [];
  bound = [];
  keeper = createTileKeeper(
    createTileTracker((tiles) => {
      shown = tiles.map(({ tileId }) => tileId);
      paused = tiles.filter((each) => each.paused).map(({ tileId }) => tileId);
    }),
    (chimeId, element) => bound.push([chimeId, element]),
  );
});
afterEach(() => mock.timers.reset());

it('gives the video that comes back the same tile and element', () => {
  const [camera, share] = ['camera', 'share'] as unknown as HTMLVideoElement[];
  keeper.update(tile(1, 'A'));
  keeper.update(tile(2, 'A', { isContent: true }));
  keeper.bind(1, camera);
  keeper.bind(2, share);
  keeper.restarting();
  keeper.remove(1);
  keeper.remove(2);
  assert.deepEqual(shown, [2, 1]);
  assert.equal(keeper.chimeId(1), null);
  keeper.started();
  keeper.update(tile(8, 'A', { isContent: true }));
  keeper.update(tile(9, 'A'));
  assert.deepEqual(shown, [2, 1]);
  assert.equal(keeper.chimeId(1), 9);
  assert.deepEqual(bound, [
    [1, camera],
    [2, share],
    [8, share],
    [9, camera],
  ]);
  assert.equal(keeper.unbind(1), 9);
  // Turning it off later takes it away as usual.
  keeper.remove(9);
  mock.timers.tick(60_000);
  assert.deepEqual(shown, [2]);
});

it('lets go of videos that are not coming back', () => {
  for (const [id, who] of ['A', 'B', 'C'].entries()) keeper.update(tile(id, who));
  keeper.restarting();
  for (const id of [0, 1, 2]) keeper.remove(id);
  mock.timers.tick(60_000);
  assert.deepEqual(shown, [0, 1, 2]);
  keeper.senders(['B', 'C']);
  assert.deepEqual(shown, [1, 2]);
  keeper.started();
  keeper.update(tile(7, 'B'));
  mock.timers.tick(15_000);
  assert.deepEqual(shown, [1]);
  assert.equal(keeper.chimeId(1), 7);
});

it('does not hold your own camera, a camera turned off, or one already replaced', () => {
  keeper.update(tile(1, 'A'));
  keeper.remove(1);
  assert.deepEqual(shown, []);
  keeper.update(tile(2, 'me', { isLocal: true }));
  keeper.update(tile(3, 'B'));
  keeper.restarting();
  keeper.remove(2);
  keeper.update(tile(4, 'B'));
  keeper.remove(3);
  assert.deepEqual(shown, [4]);
});

it('marks videos as paused while Chime pauses them or they wait to come back', () => {
  keeper.update(tile(1, 'A'));
  keeper.update(tile(2, 'B'));
  keeper.update({ ...tile(1, 'A'), paused: true });
  assert.deepEqual(paused, [1]);
  keeper.update({ ...tile(1, 'A'), paused: false });
  assert.deepEqual(paused, []);
  keeper.restarting();
  keeper.remove(1);
  keeper.remove(2);
  assert.deepEqual(paused, [1, 2]);
  keeper.started();
  keeper.update({ ...tile(8, 'A'), paused: false });
  assert.deepEqual(paused, [2]);
});
