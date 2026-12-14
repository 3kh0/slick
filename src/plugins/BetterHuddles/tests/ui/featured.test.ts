import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { featuredVideoTile, nextFeaturedSpeaker, orderSpeakers } from '../../ui/featured.ts';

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

describe('featuredVideoTile', () => {
  it("prefers someone else's screen share", () => {
    const tiles = [tile(1, 'a'), tile(2, 'b', { isContent: true })];
    assert.equal(featuredVideoTile(tiles, 'a', 'me')?.tileId, 2);
  });

  it('skips your own screen share', () => {
    const tiles = [tile(1, 'me', { isContent: true }), tile(2, 'a')];
    assert.equal(featuredVideoTile(tiles, 'a', 'me')?.tileId, 2);
  });

  it("then the speaker's camera, then anyone's, yours last", () => {
    const tiles = [tile(1, 'me', { isLocal: true }), tile(2, 'a'), tile(3, 'b')];
    assert.equal(featuredVideoTile(tiles, 'b', 'me')?.tileId, 3);
    assert.equal(featuredVideoTile(tiles, 'c', 'me')?.tileId, 2);
    assert.equal(featuredVideoTile([tile(1, 'me', { isLocal: true })], 'a', 'me')?.tileId, 1);
    assert.equal(featuredVideoTile([], 'a', 'me'), null);
  });
});
