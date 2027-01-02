import { CONTENT_ATTENDEE_SUFFIX, type VideoTile } from './mediaSession.ts';

/** How long a video may take to come back after the call has reconnected. */
const RETURN_MS = 15_000;

const owner = ({ attendeeId, isContent }: VideoTile) => `${attendeeId}/${isContent}`;

/**
 * Chime drops everyone's video when it reconnects, then hands out a new tile for
 * each. This keeps the old tile on screen meanwhile and gives the new one its id,
 * so nothing on the stage moves or starts over.
 */
export function createTileKeeper(
  tracker: { upsert(tile: VideoTile): void; remove(tileId: number): void },
  bindVideo: (chimeId: number, element: HTMLVideoElement) => void,
) {
  /** Our tiles, by our id; no `chimeId` while waiting for the video to come back. */
  const tiles = new Map<number, { tile: VideoTile; chimeId: number | null }>();
  const elements = new Map<number, HTMLVideoElement>();
  let restarting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const find = (chimeId: number) => [...tiles].find(([, each]) => each.chimeId === chimeId)?.[0];
  const drop = (id: number) => {
    tiles.delete(id);
    tracker.remove(id);
  };
  const dropWaiting = (gone: (tile: VideoTile) => boolean = () => true) => {
    for (const [id, { tile, chimeId }] of tiles) if (chimeId === null && gone(tile)) drop(id);
  };

  return {
    update(tile: VideoTile) {
      const chimeId = tile.tileId;
      let id = find(chimeId);
      const returning = id === undefined;
      if (returning && !tile.isLocal)
        id = [...tiles].find(([, each]) => each.chimeId === null && owner(each.tile) === owner(tile))?.[0];
      const adopted = returning && id !== undefined;
      id ??= chimeId;
      const ours = { ...tile, tileId: id };
      tiles.set(id, { tile: ours, chimeId });
      tracker.upsert(ours);
      const element = elements.get(id);
      if (adopted && element) bindVideo(chimeId, element);
    },
    remove(chimeId: number) {
      const id = find(chimeId);
      if (id === undefined) return;
      const { tile } = tiles.get(id)!;
      const replaced = [...tiles.values()].some((each) => each.tile !== tile && owner(each.tile) === owner(tile));
      if (!restarting || tile.isLocal || replaced) drop(id);
      else {
        const waiting = { ...tile, paused: true };
        tiles.set(id, { tile: waiting, chimeId: null });
        tracker.upsert(waiting);
      }
    },
    restarting() {
      restarting = true;
      clearTimeout(timer);
    },
    started() {
      restarting = false;
      clearTimeout(timer);
      timer = setTimeout(dropWaiting, RETURN_MS);
    },
    /** Who's sending video now, as Chime attendee ids (screen shares have their own). */
    senders(attendeeIds: string[]) {
      dropWaiting(
        ({ attendeeId, isContent }) => !attendeeIds.includes(attendeeId + (isContent ? CONTENT_ATTENDEE_SUFFIX : '')),
      );
    },
    dropWaiting,
    bind(id: number, element: HTMLVideoElement) {
      elements.set(id, element);
      const chimeId = tiles.has(id) ? tiles.get(id)!.chimeId : id;
      if (chimeId !== null) bindVideo(chimeId, element);
    },
    /** Forgets the element and says which Chime tile it was on. */
    unbind(id: number) {
      elements.delete(id);
      return tiles.get(id)?.chimeId ?? null;
    },
    chimeId: (id: number) => tiles.get(id)?.chimeId ?? null,
    stop: () => clearTimeout(timer),
  };
}
