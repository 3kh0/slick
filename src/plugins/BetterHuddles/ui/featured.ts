// Who the huddle card puts forward: the person talking, and the video worth showing.

import type { VideoTile } from '../media/mediaSession.ts';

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

/** Someone else's screen share, else the featured person's camera, else any camera (yours last). */
export function featuredVideoTile(tiles: VideoTile[], featured: string | null, localUserId: string): VideoTile | null {
  const cameras = tiles.filter((tile) => !tile.isContent);
  return (
    tiles.find((tile) => tile.isContent && tile.userId !== localUserId) ??
    cameras.find((tile) => tile.userId === featured) ??
    cameras.find((tile) => !tile.isLocal) ??
    cameras[0] ??
    null
  );
}
