import { sliceKeys } from './surfaces.ts';

type Data = Record<string, any>;

/** What hidden conversations add to Slack's unread totals. */
export type Hidden = {
  conversations: number;
  channelConversations: number;
  channelMentions: number;
  dmMentions: number;
  threadMentions: number;
  threadUnreads: number;
  /** Thread unreads and mentions left in conversations the profile shows. */
  visibleThreads: number;
};

export const NOTHING_HIDDEN: Hidden = {
  conversations: 0,
  channelConversations: 0,
  channelMentions: 0,
  dmMentions: 0,
  threadMentions: 0,
  threadUnreads: 0,
  visibleThreads: 0,
};

const record = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0);

/** A copy of an `unreadChannelCounts` entry with every count cleared. */
export function clearCounts<T>(entry: T): T {
  if (!record(entry)) return entry;
  let out: Data | undefined;
  for (const [key, value] of Object.entries(entry)) {
    if (typeof value !== 'number' || value === 0 || !/cnt|count/i.test(key)) continue;
    out ??= { ...entry };
    out[key] = 0;
  }
  return (out ?? entry) as T;
}

/**
 * Sum what hidden conversations contribute, from Slack's raw slices:
 * `unreadChannelCounts` (every conversation), `filteredUnreadChannelCounts`
 * (the unread, unmuted ones the totals count) and the per-channel thread maps.
 */
export function hiddenCounts(
  state: Data | undefined,
  hides: (id: string) => boolean,
  isDm: (id: string) => boolean,
): Hidden {
  const all = state?.unreadChannelCounts;
  const filtered = state?.filteredUnreadChannelCounts;
  const totals = state?.unreadCounts;
  const hidden = { ...NOTHING_HIDDEN };
  for (const id of sliceKeys(filtered)) {
    const entry = filtered[id];
    if (!count(entry?.unreadCnt) || !hides(id)) continue;
    hidden.conversations++;
    if (entry.isChannel) hidden.channelConversations++;
  }
  for (const id of sliceKeys(all)) {
    const entry = all[id];
    const mentions = count(entry?.unreadHighlightCnt);
    // Every DM message badges, highlighted or not.
    const dm = isDm(id);
    const badge = dm ? Math.max(mentions, count(entry?.unreadCnt)) : mentions;
    if (!badge || !hides(id)) continue;
    if (dm) hidden.dmMentions += badge;
    else hidden.channelMentions += badge;
  }
  for (const [map, field] of [
    [totals?.threadsMentionCountByChannel, 'threadMentions'],
    [totals?.threadsUnreadCountByChannel, 'threadUnreads'],
  ] as const) {
    for (const id of sliceKeys(map)) {
      if (hides(id)) hidden[field] += count(map[id]);
      else hidden.visibleThreads += count(map[id]);
    }
  }
  return hidden;
}

function withoutHidden(map: unknown, hides: (id: string) => boolean): unknown {
  if (!record(map)) return map;
  const keys = sliceKeys(map);
  if (!keys.some(hides)) return map;
  const out: Data = {};
  for (const key of keys) if (!hides(key)) out[key] = map[key];
  return out;
}

const minus = (value: unknown, amount: number) =>
  typeof value === 'number' && amount ? Math.max(0, value - amount) : value;

/** One `unreadCounts` field with hidden conversations taken out. */
export function adjustTotal(key: string, value: unknown, hidden: Hidden, hides: (id: string) => boolean): unknown {
  const { channelMentions: channels, dmMentions: dms, threadMentions, threadUnreads } = hidden;
  switch (key) {
    case 'totalUnreads':
      return minus(value, hidden.conversations);
    case 'totalUnreadsInChannels':
    case 'totalUnsuppressedUnreadsInChannels':
    case 'totalUnreadChannelConversations':
      return minus(value, hidden.channelConversations);
    case 'threadsMentionCount':
      return minus(value, threadMentions);
    case 'threadsUnreadCount':
      return minus(value, threadUnreads);
    // Slack derives these three from channelBadges.
    case 'totalUnreadHighlights':
      return minus(value, channels + dms + threadMentions + threadUnreads);
    case 'totalUnreadHighlightsWithoutDms':
      return minus(value, channels + threadMentions + threadUnreads);
    case 'totalUnreadHighlightsWithoutDmsAndThreadUnreads':
      return minus(value, channels + threadMentions);
    case 'channelBadges': {
      if (!record(value) || !(channels || dms || threadMentions || threadUnreads)) return value;
      return {
        ...value,
        channels: minus(value.channels, channels),
        dms: minus(value.dms, dms),
        thread_mentions: minus(value.thread_mentions, threadMentions),
        thread_unreads: minus(value.thread_unreads, threadUnreads),
      };
    }
    case 'threadsMentionCountByChannel':
    case 'threadsUnreadCountByChannel':
      return withoutHidden(value, hides);
    default:
      return value;
  }
}

/** `unreadCounts.threadsHasUnreads`, off once every unread thread is hidden. */
export function threadsHaveUnreads(value: unknown, hidden: Hidden): unknown {
  return value === true && hidden.threadMentions + hidden.threadUnreads > 0 && !hidden.visibleThreads ? false : value;
}

// Counts only the items Activity has loaded, the same way Slack decrements the server's per-type counts.
export function hiddenActivity(state: Data | undefined, hides: (id: unknown) => boolean): Record<string, number> {
  const items = state?.activity?.itemsByKey;
  const hidden: Record<string, number> = {};
  for (const key of sliceKeys(items)) {
    const item = items[key];
    if (!item?.isUnread || typeof item.type !== 'string' || !hides(item.channelId)) continue;
    hidden[item.type] = (hidden[item.type] ?? 0) + 1;
  }
  return hidden;
}

/** `activityIA4.unreadActivityV2BadgeCounts` without hidden conversations. */
export function adjustActivityBadges(counts: unknown, hidden: Record<string, number>): unknown {
  if (!record(counts)) return counts;
  let out: Data | undefined;
  for (const [type, amount] of Object.entries(hidden)) {
    const value = counts[type];
    if (typeof value !== 'number' || value <= 0) continue;
    out ??= { ...counts };
    out[type] = Math.max(0, value - amount);
  }
  return out ?? counts;
}
