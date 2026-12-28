export type Kind = 'senders' | 'channels';
export type Entry = { id: string; name: string; detail?: string; image?: string };

const ID_PATTERNS: Record<Kind, RegExp> = { senders: /^[UWAB][A-Z0-9]{6,}$/, channels: /^[CDG][A-Z0-9]{6,}$/ };

export const isId = (kind: Kind, id: string): boolean => ID_PATTERNS[kind].test(id);

export function parseIds(value: string): string[] {
  return [
    ...new Set(
      value
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
}

/** Pulls the finished IDs out of typed or pasted text, leaving the rest to search for. */
export function takeIds(kind: Kind, text: string): { ids: string[]; rest: string } {
  if (!text.includes(',')) return { ids: [], rest: text };
  const parts = parseIds(text);
  return {
    ids: parts.filter((part) => isId(kind, part)),
    rest: parts.filter((part) => !isId(kind, part)).join(', '),
  };
}

export function senderOf(member: any): Entry | undefined {
  if (!member || !/^[UW][A-Z0-9]+$/.test(member.id)) return;
  const { profile } = member;
  const realName = profile?.real_name || member.real_name;
  const name = profile?.display_name || realName || member.name;
  if (!name) return;
  return {
    id: member.id,
    name,
    detail: realName && realName !== name ? realName : undefined,
    image: profile?.image_48 || profile?.image_72 || profile?.image_24,
  };
}

export function channelOf(channel: any): Entry | undefined {
  if (!channel?.name || !isId('channels', channel.id ?? '')) return;
  return { id: channel.id, name: `#${channel.name}`, detail: channel.is_private ? 'Private' : undefined };
}

/** Rows from Slack's autocomplete, minus the ones already in the list. */
export function entryResults(kind: Kind, results: unknown, chosen: string[]): Entry[] {
  const [type, entryOf] = kind === 'senders' ? (['member', senderOf] as const) : (['channel', channelOf] as const);
  const entries = new Map<string, Entry>();
  for (const result of Array.isArray(results) ? results : []) {
    if (result?.type !== type || result.item?.deleted) continue;
    const entry = entryOf(result.item);
    if (entry && !chosen.includes(entry.id)) entries.set(entry.id, entry);
  }
  return [...entries.values()];
}

export function entryOptions(
  kind: Kind,
  search: string,
  found: { query: string; results: unknown } | null,
  ids: string[],
): Entry[] {
  if (isId(kind, search)) return ids.includes(search) ? [] : [{ id: search, name: search, detail: 'Add this ID' }];
  return found?.query === search ? entryResults(kind, found.results, ids) : [];
}
