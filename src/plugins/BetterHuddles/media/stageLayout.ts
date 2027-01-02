import type { PendingInvitee, InviteStatus } from '../huddleInvite.ts';
import type { CallAttendee, VideoTile } from './mediaSession.ts';

/**
 * What the huddle window shows: one tile per attendee, so someone on two
 * devices shows twice as in Slack (their camera, or
 * their profile photo when it's off) plus a tile per screen share, laid out
 * at the biggest size that fits the window. Pure, so the layout is testable.
 */

export type StageEntry = { pinned?: boolean; /** See `nameTiles`. */ name?: string } & (
  | { kind: 'video'; key: string; tile: VideoTile; userId: string | null; attendeeId: string | null }
  | {
      kind: 'photo';
      key: string;
      userId: string;
      attendeeId: string;
      dropped?: boolean;
      /** Their camera, until it has a picture to show. */
      camera?: VideoTile;
    }
  | { kind: 'invited'; key: string; userId: string; attendeeId: null; status: InviteStatus }
  /** In the huddle as far as Slack knows, before the call has connected to them. */
  | { kind: 'waiting'; key: string; userId: string; attendeeId: null }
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
    dropped?: readonly CallAttendee[];
    hasPicture?: (tile: VideoTile) => boolean;
  } = {},
): StageEntry[] {
  const people = attendees.filter((attendee) => attendee.attendeeId !== local?.attendeeId);
  if (local) people.push(local);
  const dropped = new Set(options.dropped?.map(({ attendeeId }) => attendeeId));
  const cameras = tiles.filter((tile) => !tile.isContent && !dropped.has(tile.attendeeId ?? ''));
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
    const ready = camera && (options.hasPicture?.(camera) ?? true);
    const entry: StageEntry = ready
      ? { ...videoEntry(camera), ...attendee }
      : {
          kind: 'photo',
          key: `photo-${attendee.attendeeId}`,
          ...attendee,
          ...(dropped.has(attendee.attendeeId) && { dropped: true }),
          ...(camera && { camera }),
        };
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
      entry.kind === 'photo' &&
      !entry.pinned &&
      (!options.hideNonVideo || entry.camera || options.raisedHands?.has(entry.attendeeId)),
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

export function waitingEntry(userId: string): StageEntry {
  return { kind: 'waiting', key: `waiting-${userId}`, userId, attendeeId: null };
}

/**
 * Names each person's tile after them, not their device, so it stays the same tile from
 * waiting or invited to connected. A second device gets its own name. `names` is the last result, by device.
 */
export function nameTiles(entries: StageEntry[], names: ReadonlyMap<string, string>) {
  const isPerson = (entry: StageEntry) => entry.userId && !(entry.kind === 'video' && entry.tile.isContent);
  const next = new Map<string, string>();
  const taken = new Set<string>();
  for (const { attendeeId } of entries.filter(isPerson)) {
    const name = attendeeId && names.get(attendeeId);
    if (!name || taken.has(name)) continue;
    next.set(attendeeId, name);
    taken.add(name);
  }
  const named = entries.map((entry) => {
    if (!isPerson(entry)) return entry;
    let name = entry.attendeeId ? next.get(entry.attendeeId) : undefined;
    if (!name) {
      name = `user-${entry.userId}`;
      if (taken.has(name)) name = entry.attendeeId ? `person-${entry.attendeeId}` : entry.key;
      taken.add(name);
      if (entry.attendeeId) next.set(entry.attendeeId, name);
    }
    return { ...entry, name };
  });
  return { entries: named, names: next };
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

/** Width over height: a video's own shape, unless people's cameras are cropped square. */
export function tileRatio(entry: StageEntry, ratios: Readonly<Record<number, number>>, square: boolean) {
  if (entry.kind !== 'video' || (square && !entry.tile.isContent)) return PARTICIPANT_ASPECT_RATIO;
  return ratios[entry.tile.tileId] ?? DEFAULT_VIDEO_ASPECT_RATIO;
}

/** A video's shape wobbles by a percent or two when its quality changes; the layout shouldn't. */
export function steadyRatio(current: number | undefined, next: number) {
  return current && Math.abs(next / current - 1) < 0.03 ? current : next;
}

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

// Rows that fit about as well as each other fill from the top, so a few pixels never rearrange them.
const NEAR_TIE = 0.95;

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
        if (rows < best.rows || (rows === best.rows && cost < best.cost * NEAR_TIE)) best = { rows, cost, start };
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

export function tileIdentity(entry: StageEntry) {
  if (entry.name) return entry.name;
  return entry.attendeeId && !(entry.kind === 'video' && entry.tile.isContent)
    ? 'person-' + entry.attendeeId
    : entry.key;
}

// Keep existing occupants in compatible slots when a camera changes.
export function keepTileSlots(entries: StageEntry[], previous: string[], hands: ReadonlySet<string>, compact: boolean) {
  if (!previous.length) return entries;
  const result = entries.slice();
  const rank = (entry: StageEntry) =>
    isFeatured(entry) || entry.kind === 'invited' || hands.has(entry.attendeeId ?? '')
      ? null
      : compact
        ? entry.kind === 'waiting'
          ? 'photo'
          : entry.kind
        : 'person';
  for (const kind of compact ? ['video', 'photo'] : ['person']) {
    const slots = entries.flatMap((entry, i) => (rank(entry) === kind ? [i] : []));
    const waiting = new Map(slots.map((i) => [tileIdentity(entries[i]), entries[i]]));
    const holes: number[] = [];
    for (const i of slots) {
      const occupant = waiting.get(previous[i]);
      if (occupant) {
        result[i] = occupant;
        waiting.delete(previous[i]);
      } else holes.push(i);
    }
    let next = 0;
    for (const entry of waiting.values()) result[holes[next++]] = entry;
  }
  return result;
}

export function groupParticipants(entries: StageEntry[], hands: ReadonlySet<string>, compact: boolean) {
  if (!compact || !entries.some((entry) => entry.kind === 'video')) return entries.map((entry) => [entry]);
  const groups: StageEntry[][] = [];
  const small = (entry: StageEntry) =>
    entry.kind === 'invited' ||
    entry.kind === 'waiting' ||
    (entry.kind === 'photo' && !entry.pinned && !hands.has(entry.attendeeId));
  let start = 0;
  while (start < entries.length) {
    let end = start;
    while (end < entries.length && small(entries[end])) end++;
    if (end === start) groups.push([entries[start++]]);
    while (start < end) {
      const next = end - start === 5 ? start + 2 : Math.min(start + 4, end);
      groups.push(entries.slice(start, next));
      start = next;
    }
  }
  return groups;
}

export function stageCells(groups: StageEntry[][], rects: TileRect[]) {
  const cells: (TileRect & { group: StageEntry[]; alignLeft: boolean })[] = [];
  for (let start = 0; start < rects.length;) {
    const first = rects[start];
    let end = start + 1;
    while (end < rects.length && rects[end].y === first.y) end++;
    const row = groups.slice(start, end);
    const mixed = row.some((group) => group.length === 1);
    if (!mixed && row.length > 1 && row.some((group) => group.length === 3)) {
      // Preserve who's above whom, but center the short line across all the columns.
      const top = row.flatMap((group) => group.slice(0, Math.ceil(group.length / 2)));
      const bottom = row.flatMap((group) => group.slice(Math.ceil(group.length / 2)));
      const last = rects[end - 1];
      cells.push({ ...first, width: last.x + last.width - first.x, group: [...top, ...bottom], alignLeft: false });
    } else {
      for (let i = start; i < end; i++) {
        const group = groups[i];
        cells.push({ ...rects[i], group, alignLeft: mixed && group.length === 3 });
      }
    }
    start = end;
  }
  return cells;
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
  if (!hasPins && shares.length === 1 && selection === 'tile-' + shares[0].tileId) return 'shares';
  if (selection) return selection;
  if (hasPins) return 'shares';
  if (grid) return 'grid';
  return first && shares.length > 1 ? 'tile-' + shares[0].tileId : 'shares';
}

export function stageSections(entries: StageEntry[], expandedKey: string | null) {
  const featured = entries.filter(isFeatured);
  const expanded = entries.find((entry) => (entry.kind === 'video' || entry.pinned) && entry.key === expandedKey);
  const focus = expanded ? [expanded] : expandedKey === 'grid' ? [] : featured;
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
  captions: boolean,
  overlay = false,
) {
  const pair = ratios.length === 2 && ratios.includes(1) && width >= height;
  const maxTileHeight = pair
    ? Math.max(1, Math.min(maxHeight, Math.floor((width - gap) / (ratios[0] + ratios[1]))))
    : maxHeight;
  const fit = (available: number) => {
    // Let captions take up to a fifth of a tile before making the grid scroll.
    const minimum = captions && !overlay ? Math.floor(minHeight * 0.8) : minHeight;
    return fitGrid(ratios, width, available, gap, { minTileHeight: Math.min(minimum, available), maxTileHeight });
  };
  const full = fit(height);
  if (!captions) return { rects: full, slot: null };
  // Leave room for a full large caption line and the panel padding.
  const band = Math.min(height, 152, Math.max(44, Math.floor(height * 0.3)));
  const slot = { x: 0, y: height - band, width: Math.min(485, width), height: band };
  if (overlay) return { rects: full, slot };
  const limit = Math.max(1, slot.y - gap);
  const last = full.at(-1);
  if (!last) return { rects: full, slot };
  const shift = Math.max(0, last.y + last.height - limit);
  const rects = shift <= full[0].y ? full.map((rect) => ({ ...rect, y: rect.y - shift })) : fit(limit);
  return { rects, slot };
}
