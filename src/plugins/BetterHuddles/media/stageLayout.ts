import type { PendingInvitee, InviteStatus } from '../huddleInvite.ts';
import type { CallAttendee, VideoTile } from './mediaSession.ts';

/**
 * What the huddle window shows: one tile per attendee, so someone on two
 * devices shows twice as in Slack (their camera, or
 * their profile photo when it's off) plus a tile per screen share, laid out
 * at the biggest size that fits the window. Pure, so the layout is testable.
 */

export type StageEntry = { pinned?: boolean } & (
  | { kind: 'video'; key: string; tile: VideoTile; userId: string | null; attendeeId: string | null }
  | { kind: 'photo'; key: string; userId: string; attendeeId: string }
  | { kind: 'invited'; key: string; userId: string; attendeeId: null; status: InviteStatus }
);

export const DEFAULT_VIDEO_ASPECT_RATIO = 16 / 9;

/**
 * Screen shares and pins first, then everyone with their camera on, then any camera Chime
 * couldn't match to an attendee (so no video is ever dropped), then photos, then
 * anyone invited who hasn't joined yet. You're last of the cameras or the photos.
 */
export function buildStageEntries(
  tiles: VideoTile[],
  attendees: CallAttendee[],
  local: CallAttendee | null,
  options: {
    hideNonVideo?: boolean;
    raisedHands?: ReadonlySet<string>;
    pinnedAttendees?: ReadonlySet<string>;
    invitees?: readonly PendingInvitee[];
  } = {},
): StageEntry[] {
  const people = attendees.filter((attendee) => attendee.attendeeId !== local?.attendeeId);
  if (local) people.push(local);
  const cameras = tiles.filter((tile) => !tile.isContent);
  const videoEntry = (tile: VideoTile): Extract<StageEntry, { kind: 'video' }> => ({
    kind: 'video',
    key: `tile-${tile.tileId}`,
    tile,
    userId: tile.userId,
    attendeeId: tile.attendeeId ?? null,
  });
  const shares = tiles.filter((tile) => tile.isContent).map(videoEntry);
  const placed = new Set<number>();
  const owns = (tile: VideoTile, attendee: CallAttendee) =>
    tile.attendeeId ? tile.attendeeId === attendee.attendeeId : tile.userId === attendee.userId;
  const participants = people.map((attendee): StageEntry => {
    const camera = cameras.find((tile) => owns(tile, attendee) && !placed.has(tile.tileId));
    if (camera) placed.add(camera.tileId);
    const entry: StageEntry = camera
      ? { ...videoEntry(camera), ...attendee }
      : { kind: 'photo', key: `photo-${attendee.attendeeId}`, ...attendee };
    // A pin follows the attendee through camera changes, independently of their screen share.
    return options.pinnedAttendees?.has(attendee.attendeeId)
      ? { ...entry, pinned: true, key: `pin-${attendee.attendeeId}` }
      : entry;
  });
  const unmatched = cameras.filter((tile) => !placed.has(tile.tileId)).map(videoEntry);
  const pinned = participants.filter((entry) => entry.pinned);
  const withVideo = participants.filter((entry) => entry.kind === 'video' && !entry.pinned);
  const photos = participants.filter(
    (entry) =>
      entry.kind === 'photo' && !entry.pinned && (!options.hideNonVideo || options.raisedHands?.has(entry.attendeeId)),
  );
  const invited = options.hideNonVideo
    ? []
    : (options.invitees ?? []).map(({ userId, status }): StageEntry => ({
        kind: 'invited',
        key: `invited-${userId}`,
        userId,
        attendeeId: null,
        status,
      }));
  return [...shares, ...pinned, ...withVideo, ...unmatched, ...photos, ...invited];
}

export function hiddenAttendees(entries: StageEntry[], attendees: CallAttendee[]) {
  const visible = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === 'video' && entry.tile.isContent) continue;
    if (entry.attendeeId) visible.add(entry.attendeeId);
  }
  return attendees.filter(({ attendeeId }) => !visible.has(attendeeId));
}

export const PARTICIPANT_ASPECT_RATIO = 1;

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function stripTileSize(ratios: number[], length: number, limit: number, gap: number) {
  if (!ratios.length) return limit;
  const available = length - (ratios.length - 1) * gap;
  const fit = Math.floor(available / ratios.reduce((sum, ratio) => sum + ratio, 0));
  return Math.min(limit, Math.max(96, fit));
}

/** People's tiles stop growing at this height, so one person alone isn't a wall-sized photo. */
export const MAX_PARTICIPANT_TILE_HEIGHT = 480;
/** ...and stop shrinking at this one; past it the grid grows taller than the stage and scrolls. */
export const MIN_PARTICIPANT_TILE_HEIGHT = 160;

/** Tiles at the biggest size that fits, within the limits; rows start at the top when even the smallest overflows. */
export function fitGrid(
  aspectRatios: number[],
  width: number,
  height: number,
  gap: number,
  { maxTileHeight = Infinity, minTileHeight = 0 }: { maxTileHeight?: number; minTileHeight?: number } = {},
): TileRect[] {
  if (!aspectRatios.length || width <= 0 || height <= 0) return [];
  function pack(tileHeight: number) {
    const widths = aspectRatios.map((ratio) => Math.floor(tileHeight * ratio));
    const plans = [{ rows: 0, cost: 0, start: 0 }];
    for (let end = 1; end <= widths.length; end++) {
      let rowWidth = 0;
      let best = { rows: Infinity, cost: Infinity, start: 0 };
      for (let start = end - 1; start >= 0; start--) {
        rowWidth += widths[start] + (start === end - 1 ? 0 : gap);
        if (rowWidth > width) break;
        const rows = plans[start].rows + 1;
        const cost = plans[start].cost + (width - rowWidth) ** 2;
        if (rows < best.rows || (rows === best.rows && cost < best.cost)) best = { rows, cost, start };
      }
      plans.push(best);
    }
    return { widths, plans, rows: plans.at(-1)!.rows };
  }
  let low = 0;
  let high = Math.floor(Math.min(height, maxTileHeight)) + 1;
  while (high - low > 1) {
    const candidate = Math.floor((low + high) / 2);
    const { rows } = pack(candidate);
    if (rows * candidate + (rows - 1) * gap <= height) low = candidate;
    else high = candidate;
  }
  // Never so tall that one tile is wider than the stage.
  const floor = Math.min(minTileHeight, maxTileHeight, Math.floor(width / Math.max(...aspectRatios)));
  if (low < floor) low = floor;
  if (!low) return [];
  const { widths, plans, rows } = pack(low);
  const top = Math.max(0, height - (rows * low + (rows - 1) * gap)) / 2;
  const rects: TileRect[] = Array(aspectRatios.length);
  let end = widths.length;
  for (let row = rows - 1; row >= 0; row--) {
    const start = plans[end].start;
    const rowWidth = widths.slice(start, end).reduce((sum, value) => sum + value, 0) + (end - start - 1) * gap;
    let x = Math.floor((width - rowWidth) / 2);
    const y = Math.floor(top + row * (low + gap));
    for (let index = start; index < end; index++) {
      rects[index] = { x, y, width: widths[index], height: low };
      x += widths[index] + gap;
    }
    end = start;
  }
  return rects;
}

export function prioritizeHands(entries: StageEntry[], hands: ReadonlySet<string>) {
  if (!hands.size) return entries;
  const rank = (e: StageEntry) => (isFeatured(e) ? 0 : e.attendeeId && hands.has(e.attendeeId) ? 1 : 2);
  return entries.toSorted((a, b) => rank(a) - rank(b));
}

export function groupParticipants(entries: StageEntry[], hands: ReadonlySet<string>, compact: boolean) {
  if (!compact || (entries.length < 4 && entries.every((e) => e.kind === 'photo'))) return entries.map((e) => [e]);
  const groups: StageEntry[][] = [];
  let photos: StageEntry[] = [];
  const flush = () => {
    if (photos.length) groups.push(photos);
    photos = [];
  };
  for (const entry of entries) {
    if (entry.kind === 'photo' && !entry.pinned && !hands.has(entry.attendeeId)) {
      photos.push(entry);
      if (photos.length === 4) flush();
    } else {
      flush();
      groups.push([entry]);
    }
  }
  flush();
  return groups;
}

function isFeatured(entry: StageEntry) {
  return entry.pinned || (entry.kind === 'video' && entry.tile.isContent);
}

export function sharingView(
  selection: string,
  shares: readonly { tileId: number }[],
  grid: boolean,
  first: boolean,
  hasPins = false,
) {
  if (selection) return selection;
  if (hasPins) return 'shares';
  if (grid) return 'grid';
  return first && shares.length > 1 ? 'tile-' + shares[0].tileId : 'shares';
}

export function stageSections(entries: StageEntry[], expandedKey: string | null, compactKeys: readonly string[] = []) {
  const featured = entries.filter(isFeatured);
  const expanded = entries.find((entry) => (entry.kind === 'video' || entry.pinned) && entry.key === expandedKey);
  const focus = expanded
    ? [expanded]
    : expandedKey === 'grid'
      ? []
      : featured.filter((entry) => !compactKeys.includes(entry.key));
  return {
    expanded,
    featured,
    main: focus.length ? focus : entries,
    sidebar: focus.length ? entries.filter((entry) => !focus.includes(entry)) : [],
  };
}

/**
 * How much to shrink a tile's name pill and buttons: full size at 280px and up,
 * never below half size, so names stay readable in small tiles.
 */
export function tileTextScale(width: number, height: number): number {
  return Math.min(1, Math.max(0.5, Math.min(width, height) / 280));
}

/** "Sofia Egan (they/them)", or just the name when no pronouns are set. */
export function nameWithPronouns(name: string, pronouns: string | undefined): { name: string; pronouns: string } {
  const trimmed = pronouns?.trim() ?? '';
  return { name, pronouns: trimmed ? `(${trimmed})` : '' };
}

export function captionGrid(
  ratios: number[],
  width: number,
  height: number,
  gap: number,
  minHeight: number,
  maxHeight: number,
  reserve: boolean,
  captionHeight = 152,
) {
  const fit = (values: number[], h = height, minimum = minHeight) =>
    fitGrid(values, width, h, gap, { minTileHeight: minimum, maxTileHeight: maxHeight });
  const full = fit(ratios);
  if (!reserve || !captionHeight) return { rects: full, slot: null };
  const maxCaption = Math.min(152, Math.floor(height * 0.3));
  const h = Math.min(maxCaption, captionHeight);
  const limit = Math.max(0, height - h - gap);
  const below = { width: Math.min(485, width), height: h, maxHeight: maxCaption, x: 0, y: height - h };
  const bottom = full.at(-1);
  if (!bottom) return { rects: full, slot: below };
  const edge = bottom.y + bottom.height;
  // Choose the caption column independently of text wrapping, so it can't oscillate with the width.
  if (full[0].y !== bottom.y && edge - full[0].y + maxCaption + gap > height) {
    const above = fit(ratios, height - maxCaption - gap, 0);
    const packed = fit([...ratios, 1.4], height, 0);
    const last = packed.at(-1);
    if (last && last.width >= 190 && last.height >= 108 && last.height >= (above[0]?.height ?? 0)) {
      const first = packed.findIndex((r) => r.y === last.y);
      if (first < ratios.length) {
        const slot = { ...last, x: packed[first].x, height: height - last.y, maxHeight: height - last.y };
        const rects = packed.slice(0, -1).map((r, i) => (i < first ? r : { ...r, x: r.x + last.width + gap }));
        return { rects, slot };
      }
    }
  }
  const shift = Math.max(0, edge - limit);
  const rects = shift <= full[0].y ? full.map((r) => ({ ...r, y: r.y - shift })) : fit(ratios, limit, 0);
  return { rects, slot: below };
}
