// Who the huddle card puts forward: the person talking, and who its small video view shows.

import type { StageEntry } from '../media/stageLayout.ts';

/** Everyone talking right now, other people first (in call order), you last. */
export function orderSpeakers(speaking: ReadonlySet<string>, participants: string[], localUserId: string): string[] {
  const others = participants.filter((userId) => userId !== localUserId && speaking.has(userId));
  const unlisted = [...speaking].filter((userId) => userId !== localUserId && !participants.includes(userId));
  return [...others, ...unlisted, ...(speaking.has(localUserId) ? [localUserId] : [])];
}

/** Keeps showing the same person while they talk, and the last speaker once it goes quiet. */
export function nextFeaturedSpeaker(
  previous: string | null,
  speakers: string[],
  participants: string[],
  localUserId: string,
): string | null {
  if (speakers.length) return previous && speakers.includes(previous) ? previous : speakers[0];
  if (previous && (previous === localUserId || participants.includes(previous))) return previous;
  return participants.find((userId) => userId !== localUserId) ?? (localUserId || null);
}

type VideoEntry = Extract<StageEntry, { kind: 'video' }>;

/** The card's video: someone else's screen share, or up to four people and a count of the rest. */
export type MiniView = { kind: 'share'; entry: VideoEntry } | { kind: 'people'; cells: StageEntry[]; more: number };

const MINI_VIEW_SLOTS = 4;

/**
 * Stage order (cameras first, you last of them), without anyone invited. With
 * more people than fit, the last slot goes to `lastSpeaker` when they'd be hidden.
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
  const cells = people.slice(0, MINI_VIEW_SLOTS - 1);
  const speaker = lastSpeaker ? people.find((entry) => entry.attendeeId === lastSpeaker) : undefined;
  if (speaker && !cells.includes(speaker)) cells[cells.length - 1] = speaker;
  return { kind: 'people', cells, more: people.length - cells.length };
}
