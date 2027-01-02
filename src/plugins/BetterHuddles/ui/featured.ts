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
  const device = state.attendees.find((a) => a.userId === userId && state.speakingAttendees.has(a.attendeeId));
  const cameras = state.tiles.filter(
    (tile) => !tile.isContent && (tile.isLocal ? userId === state.localUserId : tile.userId === userId),
  );
  const camera = cameras.find((tile) => device && tile.attendeeId === device.attendeeId) ?? cameras[0];
  return { userId, camera };
}

/** The card's video: one screen share or pinned person, or up to four people and a count of the rest. */
export type MiniView = { kind: 'one'; entry: StageEntry } | { kind: 'people'; cells: StageEntry[]; more: number };

const MINI_VIEW_SLOTS = 4;

const isSharedWithYou = (entry: StageEntry) => entry.kind === 'video' && entry.tile.isContent && !entry.tile.isLocal;

/** What the card's video can show on its own. */
export const miniChoices = (entries: StageEntry[]) =>
  entries.filter((entry) => isSharedWithYou(entry) || (entry.pinned && entry.kind !== 'invited'));

/**
 * Stage order (cameras first, you last of them), without anyone invited. With
 * more people than fit, your camera and `lastSpeaker` keep their places.
 * `chosen` is 'grid' for the people, or the key of what to show on its own.
 */
export function miniView(entries: StageEntry[], lastSpeaker: string | null, chosen = ''): MiniView {
  const one =
    miniChoices(entries).find((entry) => entry.key === chosen) ??
    (chosen === 'grid' ? undefined : entries.find(isSharedWithYou));
  if (one) return { kind: 'one', entry: one };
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
