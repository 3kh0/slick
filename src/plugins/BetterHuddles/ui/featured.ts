// Who the huddle card puts forward: the person talking, and who its small video view shows.

import type { VideoTile } from '../media/mediaSession.ts';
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

/** Someone's camera, if it's on; yours from this device over another of your devices. */
export function cameraOf(tiles: VideoTile[], userId: string | null, localUserId: string): VideoTile | undefined {
  if (!userId) return undefined;
  const cameras = tiles.filter((tile) => !tile.isContent && tile.userId === userId);
  return (userId === localUserId && cameras.find((tile) => tile.isLocal)) || cameras[0];
}
