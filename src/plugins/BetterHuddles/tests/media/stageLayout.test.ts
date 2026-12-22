import { describe, it } from 'node:test';
import { expect } from '../expect.ts';
import { buildStageEntries, heldSpeaking, nameWithPronouns, stageSections } from '../../media/stageLayout.ts';

const camera = (tileId: number, userId: string | null, isLocal = false) => ({
  tileId,
  userId,
  isLocal,
  isContent: false,
});
const share = (tileId: number, userId: string) => ({ tileId, userId, isLocal: false, isContent: true });

describe('buildStageEntries', () => {
  it('shows a photo for everyone with their camera off, and video for those with it on', () => {
    const entries = buildStageEntries([camera(3, 'U2')], ['U1', 'U2', 'U3'], 'U1');
    expect(entries.map((entry) => [entry.kind, entry.userId])).toEqual([
      ['photo', 'U1'],
      ['video', 'U2'],
      ['photo', 'U3'],
    ]);
  });

  it('puts screen shares first and still shows the sharer as a person', () => {
    const entries = buildStageEntries([camera(3, 'U2'), share(7, 'U2')], ['U2'], 'U1');
    expect(entries.map((entry) => entry.key)).toEqual(['tile-7', 'tile-3', 'photo-U1']);
  });

  it('adds you even before Slack lists you as a participant', () => {
    expect(buildStageEntries([], ['U2'], 'U1').map((entry) => entry.userId)).toEqual(['U2', 'U1']);
  });

  it("never drops a camera Chime couldn't match to a participant", () => {
    const entries = buildStageEntries([camera(5, null), camera(6, 'U9')], ['U1'], 'U1');
    expect(entries.map((entry) => entry.key)).toEqual(['photo-U1', 'tile-5', 'tile-6']);
  });

  it('keeps default entries unchanged with empty options or hiding disabled', () => {
    const tiles = [camera(3, 'U2'), share(7, 'U2'), camera(8, null)];
    const participants = ['U2', 'U3'];
    const expected = buildStageEntries(tiles, participants, 'U1');
    expect(buildStageEntries(tiles, participants, 'U1', {})).toEqual(expected);
    expect(buildStageEntries(tiles, participants, 'U1', { hideNonVideo: false, raisedHands: new Set(['U3']) })).toEqual(
      expected,
    );
    expect(buildStageEntries(tiles, participants, 'U1', { raisedHands: new Set(['U3']) })).toEqual(expected);
  });

  it('hides camera-off participants including your own photo, but keeps all cameras', () => {
    const entries = buildStageEntries([camera(3, 'U2'), camera(5, null), camera(6, 'U9')], ['U2', 'U3'], 'U1', {
      hideNonVideo: true,
    });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-3', 'tile-5', 'tile-6']);
    expect(
      buildStageEntries([camera(4, 'U1', true)], ['U2'], 'U1', { hideNonVideo: true }).map((entry) => entry.key),
    ).toEqual(['tile-4']);
  });

  it('keeps raised-hand photos including your own, without adding users outside the participant list', () => {
    const entries = buildStageEntries([camera(3, 'U2')], ['U2', 'U3', 'U4'], 'U1', {
      hideNonVideo: true,
      raisedHands: new Set(['U1', 'U2', 'U3', 'U9']),
    });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-3', 'photo-U3', 'photo-U1']);
  });

  it('shows camera-off participants who are talking only when showTalking is on', () => {
    const tiles = [camera(3, 'U2')];
    const participants = ['U2', 'U3', 'U4'];
    const speaking = new Set(['U1', 'U3']);
    expect(
      buildStageEntries(tiles, participants, 'U1', { hideNonVideo: true, speaking }).map((entry) => entry.key),
    ).toEqual(['tile-3']);
    expect(
      buildStageEntries(tiles, participants, 'U1', {
        hideNonVideo: true,
        showTalking: true,
        speaking,
      }).map((entry) => entry.key),
    ).toEqual(['tile-3', 'photo-U3', 'photo-U1']);
    expect(
      buildStageEntries(tiles, participants, 'U1', {
        hideNonVideo: false,
        showTalking: false,
        speaking,
      }).map((entry) => entry.key),
    ).toEqual(['tile-3', 'photo-U3', 'photo-U4', 'photo-U1']);
  });

  it('shows and hides camera-off participants as they start and stop talking', () => {
    const speaking = new Set<string>();
    const options = { hideNonVideo: true, showTalking: true, speaking };
    const participants = ['U2', 'U3'];
    expect(buildStageEntries([], participants, 'U1', options)).toEqual([]);
    speaking.add('U2');
    expect(buildStageEntries([], participants, 'U1', options).map((entry) => entry.key)).toEqual(['photo-U2']);
    speaking.add('U1');
    expect(buildStageEntries([], participants, 'U1', options).map((entry) => entry.key)).toEqual([
      'photo-U2',
      'photo-U1',
    ]);
    speaking.clear();
    expect(buildStageEntries([], participants, 'U1', options)).toEqual([]);
  });

  it('returns an empty stage for audio-only participants without raised hands', () => {
    expect(buildStageEntries([], ['U2', 'U3'], 'U1', { hideNonVideo: true })).toEqual([]);
    expect(buildStageEntries([], ['U2', 'U3'], 'U1', { hideNonVideo: true, raisedHands: new Set() })).toEqual([]);
  });

  it('updates visible entries as cameras turn on and off and hands rise and lower', () => {
    const options = { hideNonVideo: true, raisedHands: new Set<string>() };
    const participants = ['U2'];
    expect(buildStageEntries([], participants, 'U1', options)).toEqual([]);
    expect(
      buildStageEntries([camera(3, 'U2'), camera(4, 'U1', true)], participants, 'U1', options).map(
        (entry) => entry.key,
      ),
    ).toEqual(['tile-3', 'tile-4']);
    expect(buildStageEntries([], participants, 'U1', options)).toEqual([]);
    options.raisedHands.add('U2');
    expect(buildStageEntries([], participants, 'U1', options).map((entry) => entry.key)).toEqual(['photo-U2']);
    expect(buildStageEntries([camera(3, 'U2')], participants, 'U1', options).map((entry) => entry.key)).toEqual([
      'tile-3',
    ]);
    expect(buildStageEntries([], participants, 'U1', options).map((entry) => entry.key)).toEqual(['photo-U2']);
    options.raisedHands.clear();
    expect(buildStageEntries([], participants, 'U1', options)).toEqual([]);
  });

  it('keeps screen shares in the main stage with no sidebar when all photos are hidden', () => {
    const tiles = [share(7, 'U2'), { ...share(8, 'U1'), isLocal: true }];
    const entries = buildStageEntries(tiles, ['U2'], 'U1', { hideNonVideo: true });
    expect(entries.map((entry) => entry.key)).toEqual(['tile-7', 'tile-8']);
    const sections = stageSections(entries, null);
    expect(sections.main).toEqual(entries);
    expect(sections.sidebar).toEqual([]);
    expect(stageSections(entries, 'tile-7').sidebar.map((entry) => entry.key)).toEqual(['tile-8']);
  });

  it('does not mutate tiles, participant IDs, or raised hands', () => {
    const tiles = [camera(3, 'U2'), share(7, 'U2'), camera(8, null)];
    const participants = ['U2', 'U3'];
    const raisedHands = new Set(['U1', 'U3']);
    const options = { hideNonVideo: true, raisedHands };
    const originalTiles = structuredClone(tiles);
    const originalParticipants = [...participants];
    const originalHands = new Set(raisedHands);
    buildStageEntries(tiles, participants, 'U1', options);
    expect(tiles).toEqual(originalTiles);
    expect(participants).toEqual(originalParticipants);
    expect(raisedHands).toEqual(originalHands);
    expect(options).toEqual({ hideNonVideo: true, raisedHands: originalHands });
  });
});

describe('heldSpeaking', () => {
  const speaking = (ids: string[]) => new Set(ids);
  const spoken = (entries: Record<string, number>) => new Map(Object.entries(entries));

  it('passes the current speakers through unchanged when the hold is off', () => {
    const current = speaking(['U2']);
    expect(heldSpeaking(current, spoken({ U3: 0 }), 1_000, 0)).toBe(current);
    expect(heldSpeaking(current, spoken({ U3: 995 }), 1_000, -1)).toBe(current);
  });

  it('keeps people who spoke within the hold, and drops them once it expires', () => {
    const lastSpoken = spoken({ U2: 0, U3: 0 });
    expect(heldSpeaking(speaking([]), lastSpoken, 3_000, 5_000)).toEqual(speaking(['U2', 'U3']));
    expect(heldSpeaking(speaking([]), lastSpoken, 4_999, 5_000)).toEqual(speaking(['U2', 'U3']));
    expect(heldSpeaking(speaking([]), lastSpoken, 5_000, 5_000)).toEqual(speaking([]));
    expect(heldSpeaking(speaking([]), lastSpoken, 6_000, 5_000)).toEqual(speaking([]));
  });

  it('unions held people with whoever is speaking now, without duplicating them', () => {
    const lastSpoken = spoken({ U2: 0, U4: 998 });
    expect(heldSpeaking(speaking(['U2', 'U5']), lastSpoken, 1_000, 5_000)).toEqual(speaking(['U2', 'U4', 'U5']));
  });

  it('does not mutate the speaking set or the last-spoken map', () => {
    const current = speaking(['U2']);
    const lastSpoken = spoken({ U3: 0 });
    heldSpeaking(current, lastSpoken, 1_000, 5_000);
    expect(current).toEqual(speaking(['U2']));
    expect(lastSpoken).toEqual(spoken({ U3: 0 }));
  });
});

describe('nameWithPronouns', () => {
  it('wraps pronouns in parentheses like Slack, or leaves them out', () => {
    expect(nameWithPronouns('Sofia Egan', ' they/them ')).toEqual({ name: 'Sofia Egan', pronouns: '(they/them)' });
    expect(nameWithPronouns('Ada', undefined)).toEqual({ name: 'Ada', pronouns: '' });
  });
});
