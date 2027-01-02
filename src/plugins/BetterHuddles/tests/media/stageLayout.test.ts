import { describe, it } from 'node:test';
import { expect } from '../expect.ts';
import {
  buildStageEntries,
  groupParticipants,
  hiddenAttendees,
  nameWithPronouns,
  prioritizeHands,
  stageSections,
  sharingView,
} from '../../media/stageLayout.ts';

const camera = (tileId: number, userId: string | null, isLocal = false, attendeeId?: string) => ({
  tileId,
  userId,
  attendeeId,
  isLocal,
  isContent: false,
});
const share = (tileId: number, userId: string) => ({ tileId, userId, isLocal: false, isContent: true });
const attendees = (...userIds: string[]) => userIds.map((userId) => ({ attendeeId: `a-${userId}`, userId }));
const ME = { attendeeId: 'a-U1', userId: 'U1' };

it('shows hidden speakers by device, excluding visible cameras and raised hands but not screen shares', () => {
  const people = [...attendees('U1', 'U2', 'U3'), { userId: 'U2', attendeeId: 'phone' }];
  const tiles = [{ ...share(1, 'U1'), attendeeId: ME.attendeeId }, camera(2, 'U2', false, 'phone')];
  const entries = buildStageEntries(tiles, people, ME, { hideNonVideo: true, raisedHands: new Set(['a-U3']) });
  expect(hiddenAttendees(entries, people)).toEqual(attendees('U1', 'U2'));
  expect(hiddenAttendees(buildStageEntries(tiles, people, ME), people)).toEqual([]);
});

it('selects one or both screens only while the matching layout is active', () => {
  const screens = [share(1, 'U1'), share(2, 'U2')];
  expect(sharingView('', screens, false, false)).toEqual('shares');
  expect(sharingView('', screens, false, true)).toEqual('tile-1');
  expect(sharingView('', screens, true, true)).toEqual('grid');
  expect(sharingView('tile-2', screens, true, false)).toEqual('tile-2');
  expect(sharingView('shares', screens, false, true)).toEqual('shares');
  expect(sharingView('', screens.slice(1), false, true)).toEqual('shares');
  expect(sharingView('tile-2', screens.slice(1), true, false)).toEqual('shares');
  expect(sharingView('tile-2', screens.slice(1), true, false, true)).toEqual('tile-2');
  expect(sharingView('tile-3', screens.slice(1), true, false)).toEqual('tile-3');
  expect(sharingView('', screens, true, true, true)).toEqual('shares');
  expect(sharingView('grid', screens, false, false, true)).toEqual('grid');
});

it('keeps a pin and a screen from the same person separately selectable as their camera changes', () => {
  const people = [...attendees('U2', 'U3'), { userId: 'U2', attendeeId: 'phone' }];
  const screen = { ...share(7, 'U2'), attendeeId: 'a-U2' };
  const options = { pinnedAttendees: new Set(['a-U2', 'a-U3']) };
  for (const tiles of [[screen], [screen, camera(8, 'U2', false, 'a-U2')]]) {
    const entries = buildStageEntries(tiles, people, ME, options);
    const { main, sidebar, featured } = stageSections(entries, 'shares');
    expect(main.map((e) => e.key)).toEqual(['tile-7', 'pin-a-U2', 'pin-a-U3']);
    expect(main[1].kind).toEqual(tiles.length === 1 ? 'photo' : 'video');
    expect(featured).toEqual(main);
    expect(sidebar.map((e) => e.key)).toEqual(['photo-phone', 'photo-a-U1']);
    expect(stageSections(entries, 'pin-a-U2').main).toEqual([main[1]]);
    expect(stageSections(entries, 'tile-7').main).toEqual([main[0]]);
    const grid = stageSections(entries, 'grid');
    expect(grid.main).toEqual(entries);
    expect(grid.sidebar).toEqual([]);
    expect(grid.featured).toEqual(featured);
    expect(groupParticipants(main, new Set(), true)).toEqual(main.map((e) => [e]));
  }
});

it('keeps pinned photos large without shares and visible when photos are hidden or hands go up', () => {
  const people = attendees('U2', 'U3', 'U4');
  const hands = new Set(['a-U2']);
  const entries = buildStageEntries([camera(1, 'U4')], people, ME, {
    pinnedAttendees: new Set(['a-U3']),
    hideNonVideo: true,
    raisedHands: hands,
  });
  const { main, sidebar } = stageSections(prioritizeHands(entries, hands), 'shares');
  expect(main.map((e) => e.key)).toEqual(['pin-a-U3']);
  expect(sidebar.map((e) => e.key)).toEqual(['photo-a-U2', 'tile-1']);
  expect(hiddenAttendees(entries, people)).toEqual([]);
});
describe('buildStageEntries', () => {
  it('shows a photo for everyone with their camera off, and video for those with it on, you last', () => {
    const entries = buildStageEntries([camera(3, 'U2')], attendees('U1', 'U2', 'U3'), ME);
    expect(entries.map((entry) => [entry.kind, entry.userId])).toEqual([
      ['video', 'U2'],
      ['photo', 'U3'],
      ['photo', 'U1'],
    ]);
  });

  it('swaps a frozen camera for the photo of someone whose connection dropped', () => {
    const people = attendees('U2', 'U3');
    const stale = { ...camera(4, 'U2'), attendeeId: 'a-U2' };
    const entries = buildStageEntries([stale], people, ME, { dropped: [people[0]] });
    expect(entries.map((entry) => [entry.kind, entry.userId, 'dropped' in entry])).toEqual([
      ['photo', 'U2', true],
      ['photo', 'U3', false],
      ['photo', 'U1', false],
    ]);
  });

  it('puts everyone with their camera on before photos, you last of each', () => {
    const entries = buildStageEntries([camera(4, 'U4'), camera(9, 'U1', true)], attendees('U2', 'U3', 'U4'), ME);
    expect(entries.map((entry) => entry.key)).toEqual(['tile-4', 'tile-9', 'photo-a-U2', 'photo-a-U3']);
    expect(buildStageEntries([camera(3, 'U3')], attendees('U2', 'U3'), ME).map((entry) => entry.key)).toEqual([
      'tile-3',
      'photo-a-U2',
      'photo-a-U1',
    ]);
  });

  it('shows someone on two devices twice, each with its own camera', () => {
    const twoDevices = [
      { attendeeId: 'laptop', userId: 'U2' },
      { attendeeId: 'phone', userId: 'U2' },
    ];
    const entries = buildStageEntries([camera(3, 'U2', false, 'phone')], twoDevices, ME);
    expect(entries.map((entry) => [entry.key, entry.attendeeId])).toEqual([
      ['tile-3', 'phone'],
      ['photo-laptop', 'laptop'],
      ['photo-a-U1', 'a-U1'],
    ]);
  });

  it('puts screen shares first and still shows the sharer as a person', () => {
    const entries = buildStageEntries([camera(3, 'U2'), share(7, 'U2')], attendees('U2'), ME);
    expect(entries.map((entry) => entry.key)).toEqual(['tile-7', 'tile-3', 'photo-a-U1']);
  });

  it('adds you even before Chime lists you', () => {
    expect(buildStageEntries([], attendees('U2'), ME).map((entry) => entry.userId)).toEqual(['U2', 'U1']);
  });

  it("never drops a camera Chime couldn't match to an attendee", () => {
    const entries = buildStageEntries([camera(5, null), camera(6, 'U9')], attendees('U1'), ME);
    expect(entries.map((entry) => entry.key)).toEqual(['tile-5', 'tile-6', 'photo-a-U1']);
  });

  it('keeps default entries unchanged with empty options or hiding disabled', () => {
    const tiles = [camera(3, 'U2'), share(7, 'U2'), camera(8, null)];
    const people = attendees('U2', 'U3');
    const expected = buildStageEntries(tiles, people, ME);
    expect(buildStageEntries(tiles, people, ME, {})).toEqual(expected);
    expect(buildStageEntries(tiles, people, ME, { hideNonVideo: false, raisedHands: new Set(['a-U3']) })).toEqual(
      expected,
    );
    expect(buildStageEntries(tiles, people, ME, { raisedHands: new Set(['a-U3']) })).toEqual(expected);
  });

  it('hides camera-off attendees including your own photo, but keeps all cameras', () => {
    const entries = buildStageEntries([camera(3, 'U2'), camera(5, null), camera(6, 'U9')], attendees('U2', 'U3'), ME, {
      hideNonVideo: true,
    });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-3', 'tile-5', 'tile-6']);
    expect(
      buildStageEntries([camera(4, 'U1', true)], attendees('U2'), ME, { hideNonVideo: true }).map((entry) => entry.key),
    ).toEqual(['tile-4']);
  });

  it('only promotes the device with its hand up', () => {
    const entries = buildStageEntries([], [{ ...ME, attendeeId: 'phone' }], ME, {
      hideNonVideo: true,
      raisedHands: new Set(['phone']),
    });
    expect(entries.map((e) => e.attendeeId)).toEqual(['phone']);
  });

  it('keeps raised-hand photos including your own, without adding users outside the call', () => {
    const entries = buildStageEntries([camera(3, 'U2')], attendees('U2', 'U3', 'U4'), ME, {
      hideNonVideo: true,
      raisedHands: new Set(['a-U1', 'a-U2', 'a-U3', 'a-U9']),
    });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-3', 'photo-a-U3', 'photo-a-U1']);
  });

  it('returns an empty stage for audio-only attendees without raised hands', () => {
    expect(buildStageEntries([], attendees('U2', 'U3'), ME, { hideNonVideo: true })).toEqual([]);
    expect(buildStageEntries([], attendees('U2', 'U3'), ME, { hideNonVideo: true, raisedHands: new Set() })).toEqual(
      [],
    );
  });

  it('updates visible entries as cameras turn on and off and hands rise and lower', () => {
    const options = { hideNonVideo: true, raisedHands: new Set<string>() };
    const people = attendees('U2');
    expect(buildStageEntries([], people, ME, options)).toEqual([]);
    expect(
      buildStageEntries([camera(3, 'U2'), camera(4, 'U1', true)], people, ME, options).map((entry) => entry.key),
    ).toEqual(['tile-3', 'tile-4']);
    expect(buildStageEntries([], people, ME, options)).toEqual([]);
    options.raisedHands.add('a-U2');
    expect(buildStageEntries([], people, ME, options).map((entry) => entry.key)).toEqual(['photo-a-U2']);
    expect(buildStageEntries([camera(3, 'U2')], people, ME, options).map((entry) => entry.key)).toEqual(['tile-3']);
    expect(buildStageEntries([], people, ME, options).map((entry) => entry.key)).toEqual(['photo-a-U2']);
    options.raisedHands.clear();
    expect(buildStageEntries([], people, ME, options)).toEqual([]);
  });

  it('shows invited people last, and not while non-video participants are hidden', () => {
    const invitees = [{ userId: 'U7', status: 'joining-soon' as const }];
    const entries = buildStageEntries([camera(5, null)], attendees('U2'), ME, { invitees });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-5', 'photo-a-U2', 'photo-a-U1', 'invited-U7']);
    expect(entries.at(-1)).toEqual({
      kind: 'invited',
      key: 'invited-U7',
      userId: 'U7',
      attendeeId: null,
      status: 'joining-soon',
    });
    expect(buildStageEntries([], attendees('U2'), ME, { invitees, hideNonVideo: true })).toEqual([]);
  });

  it('keeps screen shares in the main stage with no sidebar when all photos are hidden', () => {
    const tiles = [share(7, 'U2'), { ...share(8, 'U1'), isLocal: true }];
    const entries = buildStageEntries(tiles, attendees('U2'), ME, { hideNonVideo: true });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-7', 'tile-8']);
    const sections = stageSections(entries, null);
    expect(sections.main).toEqual(entries);
    expect(sections.sidebar).toEqual([]);
    expect(stageSections(entries, 'tile-7').sidebar.map((entry) => entry.key)).toEqual(['tile-8']);
  });

  it('does not mutate tiles, attendees, or raised hands', () => {
    const tiles = [camera(3, 'U2'), share(7, 'U2'), camera(8, null)];
    const people = attendees('U2', 'U3');
    const raisedHands = new Set(['a-U1', 'a-U3']);
    const options = { hideNonVideo: true, raisedHands };
    const originalTiles = structuredClone(tiles);
    const originalPeople = structuredClone(people);
    const originalHands = new Set(raisedHands);
    buildStageEntries(tiles, people, ME, options);
    expect(tiles).toEqual(originalTiles);
    expect(people).toEqual(originalPeople);
    expect(raisedHands).toEqual(originalHands);
    expect(options).toEqual({ hideNonVideo: true, raisedHands: originalHands });
  });
});

describe('nameWithPronouns', () => {
  it('wraps pronouns in parentheses like Slack, or leaves them out', () => {
    expect(nameWithPronouns('Sofia Egan', ' they/them ')).toEqual({ name: 'Sofia Egan', pronouns: '(they/them)' });
    expect(nameWithPronouns('Ada', undefined)).toEqual({ name: 'Ada', pronouns: '' });
  });
});

it('keeps showing a photo until the camera has a picture, even while photos are hidden', () => {
  const people = attendees('U2', 'U3');
  const tiles = [camera(1, 'U2', false, 'a-U2')];
  const waiting = buildStageEntries(tiles, people, null, { hideNonVideo: true, hasPicture: () => false });
  expect(waiting.map(({ kind, userId }) => [kind, userId])).toEqual([['photo', 'U2']]);
  expect(waiting[0].kind === 'photo' && waiting[0].camera).toEqual(tiles[0]);
  const ready = buildStageEntries(tiles, people, null, { hideNonVideo: true, hasPicture: () => true });
  expect(ready.map(({ kind, userId }) => [kind, userId])).toEqual([['video', 'U2']]);
});
