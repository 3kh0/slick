export const SLACK_ID = /^[UWAB][A-Z0-9]{6,}$/;

export type Sender = { id: string; name: string; detail?: string; image?: string };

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
export function takeIds(text: string): { ids: string[]; rest: string } {
  if (!text.includes(',')) return { ids: [], rest: text };
  const parts = parseIds(text);
  return {
    ids: parts.filter((part) => SLACK_ID.test(part)),
    rest: parts.filter((part) => !SLACK_ID.test(part)).join(', '),
  };
}

export function senderOf(member: any): Sender | undefined {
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

/** Rows from Slack's member autocomplete, minus the ones already in the list. */
export function senderResults(results: unknown, chosen: string[]): Sender[] {
  const senders = new Map<string, Sender>();
  for (const result of Array.isArray(results) ? results : []) {
    if (result?.type !== 'member' || result.item?.deleted) continue;
    const sender = senderOf(result.item);
    if (sender && !chosen.includes(sender.id)) senders.set(sender.id, sender);
  }
  return [...senders.values()];
}

export function senderOptions(
  search: string,
  found: { query: string; results: unknown } | null,
  ids: string[],
): Sender[] {
  if (SLACK_ID.test(search)) return ids.includes(search) ? [] : [{ id: search, name: search, detail: 'Add this ID' }];
  return found?.query === search ? senderResults(found.results, ids) : [];
}
