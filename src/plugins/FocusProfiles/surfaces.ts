// Adapted from BetterBlock's filters: these hide by conversation, not by sender.
import { isConversationId, isUserId, pageLabel, type PageId, type Sections, type SidebarPage } from './rules.ts';

type Data = Record<string, any>;
export type Hides = { conversation(id: string): boolean; person(id: string): boolean };

export function keep<T>(items: T[], predicate: (item: T) => boolean): T[] {
  const next = items.filter(predicate);
  return next.length === items.length ? items : next;
}

/** Global search and quick switcher suggestions. */
export function hidesSuggestion(suggestion: Data, hides: Hides): boolean {
  if (suggestion.is_type_huddle || suggestion.type === 'huddle') return false;
  for (const channel of [suggestion.im, suggestion.channel, suggestion.mpim, suggestion.item]) {
    if (isConversationId(channel?.id)) return hides.conversation(channel.id);
  }
  if (isConversationId(suggestion.id)) return hides.conversation(suggestion.id);
  const member = suggestion.user ?? suggestion.member;
  const user = [member?.id, member, suggestion.item?.id, suggestion.id, suggestion.lastTokenMemberOrNull?.id].find(
    isUserId,
  );
  return user ? hides.person(user) : false;
}

/** Keep Slack's upstream selection in its original coordinates. Both the menu
 * and input (including ghost text / Enter) must use this same projection. */
export function projectSuggestions(items: Data[], selected: number | null | undefined, hides: Hides) {
  const indices: number[] = [];
  const visible = items.filter((item, index) => {
    if (hidesSuggestion(item, hides)) return false;
    indices.push(index);
    return true;
  });
  const suggestions = visible.length === items.length ? items : visible;
  const current = selected ?? 0;
  const needsSync = items.length > 0 && !indices.includes(current);
  const nextSourceIndex = needsSync ? (indices.find((index) => index >= current) ?? indices[0] ?? null) : selected;
  const selectedIndex = selected == null && !needsSync ? null : indices.indexOf(nextSourceIndex ?? -1);
  return {
    suggestions,
    selectedIndex: selectedIndex === -1 ? null : selectedIndex,
    needsSync,
    nextSourceIndex,
    canAccept: !needsSync && (items.length === 0 || suggestions.length > 0),
    sourceIndex: (index: number | null) =>
      index == null ? (indices[0] === 0 ? null : (indices[0] ?? null)) : (indices[index] ?? null),
  };
}

/** The conversation an Activity row belongs to. */
export function activityChannel(props: Data): string | undefined {
  const item = props.activityItem ?? props.item;
  return [item?.channelId, item?.channel, item?.message?.channel, props.msg?.channel, props.channelId].find(
    isConversationId,
  );
}

// Channels a section's filter tucks away, which its heading menus list by name.
const SECTION_HIDDEN_LISTS = [
  'readHiddenChannels',
  'readHiddenChannelsOrdered',
  'mutedHiddenChannelsOrdered',
  'unreadWithNoMentionsHiddenChannelsOrdered',
  'dormantHiddenChannelsOrdered',
];

/** `sidebarSections` without hidden conversations in any section's tucked-away lists. */
export function withoutHiddenChannels<T>(sections: T, hides: (id: unknown) => boolean): T {
  if (!sections || typeof sections !== 'object') return sections;
  let out: Data | undefined;
  for (const [id, entry] of Object.entries(sections as Data)) {
    if (!entry || typeof entry !== 'object') continue;
    let next: Data | undefined;
    for (const key of SECTION_HIDDEN_LISTS) {
      const list = entry[key];
      if (!Array.isArray(list)) continue;
      const kept = keep(list, (channel) => !hides(channel));
      if (kept !== list) (next ??= { ...entry })[key] = kept;
    }
    if (next) (out ??= { ...(sections as Data) })[id] = next;
  }
  return (out ?? sections) as T;
}

const startsSection = (rows: Data[], at: number) =>
  rows[at]?.type === 'sectionHeading' ||
  (rows[at]?.type === 'spacer' &&
    rows[at + 1]?.type === 'sectionHeading' &&
    rows[at]?.key === `spacer-${rows[at + 1]?.key}`);

/** Sidebar rows without sections that show nothing but their add buttons, along with their spacers. */
export function withoutEmptySections<T extends Data>(rows: T[], hides: (id: unknown) => boolean): T[] {
  let out: T[] | undefined;
  let at = 0;
  while (at < rows.length) {
    if (!startsSection(rows, at)) {
      out?.push(rows[at]!);
      at++;
      continue;
    }
    const start = at;
    const heading = rows[at]!.type === 'sectionHeading' ? rows[at]! : rows[++at]!;
    let end = at + 1;
    while (end < rows.length && !['sectionHeading', 'spacer', 'divider'].includes(rows[end]?.type)) end++;
    const empty =
      rows.slice(at + 1, end).every((row) => row?.type === 'addMore') &&
      Array.isArray(heading.channelIds) &&
      heading.channelIds.length > 0 &&
      heading.channelIds.every(hides);
    if (empty) out ??= rows.slice(0, start);
    else out?.push(...rows.slice(start, end));
    at = end;
  }
  return out ?? rows;
}

/** The keys of the page links above the sidebar's first divider or section. */
export function sidebarPageIds(rows: readonly Data[]): PageId[] {
  const ids: PageId[] = [];
  for (const row of rows) {
    if (row?.type === 'divider' || row?.type === 'sectionHeading') break;
    if (row?.role === 'treeitem' && row.type !== 'channel' && typeof row.key === 'string') ids.push(row.key);
  }
  return ids;
}

/** The sidebar's pages in its order, keeping labels from before when a page isn't on screen to read. */
export function mergePages(
  previous: readonly SidebarPage[],
  ids: readonly PageId[],
  labelOf: (id: PageId) => string | undefined,
): SidebarPage[] {
  const next = ids.map((id) => ({ id, label: labelOf(id) || pageLabel(id, previous) }));
  const same =
    next.length === previous.length &&
    next.every((page, index) => page.id === previous[index]!.id && page.label === previous[index]!.label);
  return same ? (previous as SidebarPage[]) : next;
}

/** A New message "To:" option, which names a conversation or a person by its `value`. */
export function hidesDestinationOption(option: Data, hides: Hides): boolean {
  const id = option?.value;
  if (isConversationId(id)) return hides.conversation(id);
  return isUserId(id) ? hides.person(id) : false;
}

/** Who a New message draft is addressed to: conversations, and people it has no DM with yet. */
export function composerDestinations(props: Data): { conversations: string[]; people: string[] } {
  const conversations = new Set<string>();
  const people = new Set<string>();
  for (const id of [props.contextChannelId, props.channelId]) if (isConversationId(id)) conversations.add(id);
  for (const destination of Array.isArray(props.draft?.destinations) ? props.draft.destinations : []) {
    if (isConversationId(destination?.channel_id)) conversations.add(destination.channel_id);
    for (const id of Array.isArray(destination?.user_ids) ? destination.user_ids : []) if (isUserId(id)) people.add(id);
  }
  return { conversations: [...conversations], people: [...people] };
}

/** The conversation a view shows; a thread pane's view id is just "thread". */
export function viewConversation(view: Data | null | undefined): string | undefined {
  const channel = String(view?.params?.threadId ?? '').split('-')[0];
  return isConversationId(channel) ? channel : view?.id;
}

/** Every key of a Redux slice, including the ones Slack keeps on its prototype. */
export function sliceKeys(slice: object | undefined | null): string[] {
  if (!slice) return [];
  const proto = Object.getPrototypeOf(slice);
  const keys = new Set(Object.keys(slice));
  if (proto && proto !== Object.prototype) for (const key of Object.keys(proto)) keys.add(key);
  return [...keys];
}

/** `mpdm-alice--bob--carol-1` as `alice, bob, carol`. */
/** A group DM as its people's names, falling back to the handles in its name. */
export function mpimLabel(
  channel: { name?: unknown; members?: unknown } | undefined,
  nameOf: (id: string) => string | undefined = () => undefined,
  self?: string,
): string {
  const members = Array.isArray(channel?.members) ? channel.members.filter((id) => id !== self) : [];
  const names = members.map((id) => (typeof id === 'string' ? nameOf(id) : undefined));
  if (names.length && names.every(Boolean)) return names.join(', ');
  const name = channel?.name;
  if (typeof name !== 'string') return 'Group DM';
  return (
    name
      .replace(/^mpdm-/, '')
      .replace(/-\d+$/, '')
      .replace(/^@/, '')
      .split(/--|,/)
      .filter(Boolean)
      .join(', ') || 'Group DM'
  );
}

export type SectionList = { sections: Sections; list: { id: string; name: string; emoji: string; detail: string }[] };

const SECTION_NAMES: Record<string, string> = {
  stars: 'Starred',
  channels: 'Channels',
  direct_messages: 'Direct messages',
};

/** Sidebar sections from Slack's `channelSections` slice, in sidebar order. */
export function readSections(slice: Data | undefined): SectionList | null {
  const byId = slice?.channelSectionById;
  const members = slice?.channelIdsByChannelSectionId;
  if (!byId || !members) return null;
  const ordered: unknown[] = Array.isArray(slice.orderedChannelSectionList) ? slice.orderedChannelSectionList : [];
  const ids = [
    ...new Set([...ordered.map((each) => (typeof each === 'string' ? each : (each as Data)?.id)), ...sliceKeys(byId)]),
  ];
  const sections: Sections & { members: Map<string, string[]> } = { members: new Map() };
  const list: SectionList['list'] = [];
  for (const id of ids) {
    const section = byId[id];
    if (typeof id !== 'string' || !section) continue;
    const name = section.name || SECTION_NAMES[section.type] || '';
    if (section.type === 'channels' || section.type === 'direct_messages') {
      sections[section.type === 'channels' ? 'channels' : 'dms'] = id;
      list.push({ id, name, emoji: section.emoji || '', detail: 'Everything not in another section' });
      continue;
    }
    const channels = (Array.isArray(members[id]) ? members[id] : []).filter(isConversationId);
    if (!channels.length || !name) continue;
    for (const channel of channels) sections.members.set(channel, [...(sections.members.get(channel) ?? []), id]);
    list.push({ id, name, emoji: section.emoji || '', detail: `${channels.length} conversations` });
  }
  return { sections, list };
}
