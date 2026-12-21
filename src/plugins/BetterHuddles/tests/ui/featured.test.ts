import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StageEntry } from '../../media/stageLayout.ts';
import { cameraOf, miniView, nextFeaturedSpeaker, orderSpeakers } from '../../ui/featured.ts';

const tile = (tileId: number, userId: string, extra: { isLocal?: boolean; isContent?: boolean } = {}) => ({
  tileId,
  userId,
  isLocal: false,
  isContent: false,
  ...extra,
});

describe('orderSpeakers', () => {
  it('lists other people in call order and you last', () => {
    assert.deepEqual(orderSpeakers(new Set(['me', 'b', 'a']), ['me', 'a', 'b'], 'me'), ['a', 'b', 'me']);
  });

  it('keeps speakers Chime knows before presence does', () => {
    assert.deepEqual(orderSpeakers(new Set(['x']), ['me'], 'me'), ['x']);
  });
});

describe('nextFeaturedSpeaker', () => {
  it('sticks with the current speaker while they keep talking', () => {
    assert.equal(nextFeaturedSpeaker('b', ['a', 'b'], ['a', 'b'], 'me'), 'b');
  });

  it('moves to whoever starts talking', () => {
    assert.equal(nextFeaturedSpeaker('c', ['a'], ['a', 'c'], 'me'), 'a');
  });

  it('keeps the last speaker when it goes quiet', () => {
    assert.equal(nextFeaturedSpeaker('a', [], ['me', 'a', 'b'], 'me'), 'a');
  });

  it('falls back to someone else in the call, then you', () => {
    assert.equal(nextFeaturedSpeaker('gone', [], ['me', 'b'], 'me'), 'b');
    assert.equal(nextFeaturedSpeaker(null, [], ['me'], 'me'), 'me');
  });
});

describe('miniView', () => {
  const camera = (attendeeId: string, extra: { isLocal?: boolean; isContent?: boolean } = {}): StageEntry => ({
    kind: 'video',
    key: `tile-${attendeeId}`,
    tile: { ...tile(attendeeId.length, attendeeId, extra), attendeeId },
    userId: attendeeId,
    attendeeId,
  });
  const photo = (attendeeId: string): StageEntry => ({
    kind: 'photo',
    key: `photo-${attendeeId}`,
    userId: attendeeId,
    attendeeId,
  });
  const keys = (view: ReturnType<typeof miniView>) =>
    view.kind === 'share' ? view.entry.key : [...view.cells.map((entry) => entry.key), view.more];

  it("shows someone else's screen share on its own, but not yours", () => {
    const share = camera('a', { isContent: true });
    assert.equal(keys(miniView([share, camera('b')], null)), 'tile-a');
    assert.deepEqual(keys(miniView([camera('me', { isContent: true, isLocal: true }), photo('b')], null)), [
      'photo-b',
      0,
    ]);
  });

  it('shows up to four people in stage order, without anyone invited', () => {
    const invited: StageEntry = { kind: 'invited', key: 'invited-x', userId: 'x', attendeeId: null, status: 'invited' };
    assert.deepEqual(keys(miniView([camera('a'), photo('b'), photo('c'), photo('me'), invited], null)), [
      'tile-a',
      'photo-b',
      'photo-c',
      'photo-me',
      0,
    ]);
  });

  it('counts the rest past three, keeping the last speaker in view', () => {
    const entries = [camera('a'), camera('b'), photo('c'), photo('d'), photo('e')];
    assert.deepEqual(keys(miniView(entries, null)), ['tile-a', 'tile-b', 'photo-c', 2]);
    assert.deepEqual(keys(miniView(entries, 'e')), ['tile-a', 'tile-b', 'photo-e', 2]);
    assert.deepEqual(keys(miniView(entries, 'a')), ['tile-a', 'tile-b', 'photo-c', 2]);
    assert.deepEqual(keys(miniView(entries, 'gone')), ['tile-a', 'tile-b', 'photo-c', 2]);
  });

  it('always shows your camera, but not your photo', () => {
    const cameras = [camera('a'), camera('b'), camera('c'), camera('d'), camera('me', { isLocal: true })];
    assert.deepEqual(keys(miniView(cameras, null)), ['tile-a', 'tile-b', 'tile-me', 2]);
    assert.deepEqual(keys(miniView(cameras, 'd')), ['tile-a', 'tile-d', 'tile-me', 2]);
    const photos = [camera('a'), camera('b'), camera('c'), photo('d'), photo('me')];
    assert.deepEqual(keys(miniView(photos, null)), ['tile-a', 'tile-b', 'tile-c', 2]);
  });
});

describe('cameraOf', () => {
  const tiles = [tile(1, 'a', { isContent: true }), tile(2, 'me'), tile(3, 'me', { isLocal: true }), tile(4, 'b')];

  it("finds someone's camera, not their screen share", () => {
    assert.equal(cameraOf(tiles, 'b', 'me')?.tileId, 4);
    assert.equal(cameraOf(tiles, 'a', 'me'), undefined);
    assert.equal(cameraOf(tiles, null, 'me'), undefined);
  });

  it("prefers this device's camera for you", () => {
    assert.equal(cameraOf(tiles, 'me', 'me')?.tileId, 3);
    assert.equal(cameraOf(tiles.slice(0, 2), 'me', 'me')?.tileId, 2);
  });
});
