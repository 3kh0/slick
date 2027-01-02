import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StageEntry } from '../../media/stageLayout.ts';
import { IDLE_CALL } from '../../huddleCall.ts';
import { cardFace, focusChoices, miniChoices, miniView } from '../../ui/featured.ts';

const tile = (tileId: number, userId: string, extra: { isLocal?: boolean; isContent?: boolean } = {}) => ({
  tileId,
  userId,
  isLocal: false,
  isContent: false,
  ...extra,
});

describe('focusChoices', () => {
  const entries: StageEntry[] = [
    { kind: 'video', tile: tile(1, 'a', { isContent: true }), key: 'tile-1', userId: 'a', attendeeId: 'laptop' },
    ...['b', 'c', 'a'].map((id) => ({
      kind: 'photo' as const,
      userId: id,
      attendeeId: id,
      pinned: true,
      key: 'pin-' + id,
    })),
  ];

  it('uses every slot for choices when they fit', () => {
    assert.deepEqual(focusChoices(entries, 'shares', 4), { visible: entries, more: [] });
  });

  it('reserves one slot for the menu and keeps the selected pin beside the same person’s share', () => {
    assert.deepEqual(focusChoices(entries, 'pin-a', 3), {
      visible: [entries[0], entries[3]],
      more: [entries[1], entries[2]],
    });
    assert.deepEqual(focusChoices(entries, 'grid', 3).more, entries.slice(2));
  });

  it('keeps every choice reachable when only the menu fits', () => {
    assert.deepEqual(focusChoices(entries, 'pin-c', 1), { visible: [], more: entries });
  });
});

describe('cardFace', () => {
  const local = tile(1, 'me', { isLocal: true });
  const remote = { ...tile(2, 'a'), attendeeId: 'laptop' };
  const state = {
    ...IDLE_CALL,
    localUserId: 'me',
    participants: ['a', 'me'],
    attendees: [
      { userId: 'a', attendeeId: 'laptop' },
      { userId: 'a', attendeeId: 'phone' },
    ],
    tiles: [tile(0, 'a', { isContent: true }), local, remote],
  };

  it('starts on you even with other people in the call', () => {
    assert.deepEqual(cardFace(state), { userId: 'me', camera: local });
  });

  it('prefers the speaking device’s camera and never shows a share', () => {
    const talking = { ...state, lastSpeaker: 'a', speaking: new Set(['a']) };
    const laptop = cardFace({ ...talking, speakingAttendees: new Set(['laptop']) });
    assert.deepEqual(laptop, { userId: 'a', camera: remote });
    const phone = { ...tile(3, 'a'), attendeeId: 'phone' };
    const both = { ...talking, tiles: [...state.tiles, phone], speakingAttendees: new Set(['phone']) };
    assert.equal(cardFace(both).camera, phone);
    assert.equal(cardFace({ ...talking, tiles: [local, state.tiles[0]] }).camera, undefined);
  });

  it('keeps the last speaker’s camera while quiet and switches immediately when you speak', () => {
    assert.deepEqual(cardFace({ ...state, lastSpeaker: 'a' }), { userId: 'a', camera: remote });
    const you = cardFace({ ...state, lastSpeaker: 'me', speaking: new Set(['me']) });
    assert.deepEqual(you, { userId: 'me', camera: local });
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
    view.kind === 'one' ? view.entry.key : [...view.cells.map((entry) => entry.key), view.more];

  it("shows someone else's screen share on its own, but not yours", () => {
    const share = camera('a', { isContent: true });
    assert.equal(keys(miniView([share, camera('b')], null)), 'tile-a');
    assert.deepEqual(keys(miniView([camera('me', { isContent: true, isLocal: true }), photo('b')], null)), [
      'photo-b',
      0,
    ]);
  });

  it('shows what you picked, and falls back once it is gone', () => {
    const [first, second] = [camera('a', { isContent: true }), camera('b', { isContent: true })];
    const pinned = { ...photo('c'), pinned: true } as StageEntry;
    const entries = [first, second, pinned, photo('d')];
    assert.deepEqual(
      miniChoices(entries).map(({ key }) => key),
      ['tile-a', 'tile-b', 'photo-c'],
    );
    assert.equal(keys(miniView(entries, null, 'tile-b')), 'tile-b');
    assert.equal(keys(miniView(entries, null, 'photo-c')), 'photo-c');
    assert.deepEqual(keys(miniView(entries, null, 'grid')), ['photo-c', 'photo-d', 0]);
    assert.equal(keys(miniView([first, photo('d')], null, 'tile-b')), 'tile-a');
    assert.deepEqual(keys(miniView([pinned, photo('d')], null)), ['photo-c', 'photo-d', 0]);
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
