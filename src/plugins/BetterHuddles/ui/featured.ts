import type { CallState } from '../huddleCall.ts';
import type { StageEntry } from '../media/stageLayout.ts';

export function focusChoices(entries: StageEntry[], chosen: string, slots: number) {
  if (entries.length <= slots) return { visible: entries, more: [] };
  const visible = entries.slice(0, slots - 1);
  const selected = entries.find((entry) => entry.key === chosen);
  if (visible.length && selected && !visible.includes(selected)) visible[visible.length - 1] = selected;
  return { visible, more: entries.filter((entry) => !visible.includes(entry)) };
}

export function cardFace(state: CallState) {
  const userId = state.lastSpeaker ?? state.localUserId;
  const speaking = state.speaking.has(userId);
  const device = state.attendees.find((a) => a.userId === userId && state.speakingAttendees.has(a.attendeeId));
  const camera = state.tiles.find((tile) => {
    if (tile.isContent) return false;
    if (device && tile.attendeeId) return tile.attendeeId === device.attendeeId;
    return tile.isLocal ? userId === state.localUserId : tile.userId === userId;
  });
  return { userId, speaking, camera };
}

type VideoEntry = Extract<StageEntry, { kind: 'video' }>;

/** The card's video: someone else's screen share, or up to four people and a count of the rest. */
export type MiniView = { kind: 'share'; entry: VideoEntry } | { kind: 'people'; cells: StageEntry[]; more: number };

const MINI_VIEW_SLOTS = 4;

/**
 * Stage order (cameras first, you last of them), without anyone invited. With
 * more people than fit, your camera and `lastSpeaker` keep their places.
 */
export function miniView(entries: StageEntry[], lastSpeaker: string | null): MiniView {
  const share = entries.find(
    (entry): entry is VideoEntry => entry.kind === 'video' && entry.tile.isContent && !entry.tile.isLocal,
  );
  if (share) return { kind: 'share', entry: share };
  const people = entries.filter(
    (entry) => entry.kind !== 'invited' && !(entry.kind === 'video' && entry.tile.isContent),
  );
  if (people.length <= MINI_VIEW_SLOTS) return { kind: 'people', cells: people, more: 0 };
  const shown = new Set<StageEntry>();
  const yours = people.find((entry) => entry.kind === 'video' && entry.tile.isLocal);
  if (yours) shown.add(yours);
  const speaker = lastSpeaker ? people.find((entry) => entry.attendeeId === lastSpeaker) : undefined;
  if (speaker) shown.add(speaker);
  for (const entry of people) if (shown.size < MINI_VIEW_SLOTS - 1) shown.add(entry);
  const cells = people.filter((entry) => shown.has(entry));
  return { kind: 'people', cells, more: people.length - cells.length };
}
