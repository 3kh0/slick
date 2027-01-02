import type { SlackChannel } from '$slick';

export type Section = { id: string; type: string; name?: string; emoji?: string };
export type Row = {
  type: string;
  key: string;
  id: string;
  channelSection?: Section;
  channelIds?: string[];
};

export type Selection = { ids: Set<string>; anchor?: string };
export const empty: Selection = { ids: new Set() };

export function selectable(channel?: SlackChannel) {
  return (
    !!channel &&
    (channel.is_channel || channel.is_group) &&
    !channel.is_im &&
    !channel.is_mpim &&
    channel.is_member &&
    !channel.is_archived &&
    !channel.isNonExistent
  );
}

export function destinations(sections: Section[]) {
  return sections.filter(({ type }) => type === 'standard' || type === 'stars' || type === 'channels');
}

export function sectionName(section: Section) {
  if (section.type === 'stars') return 'Starred';
  if (section.type === 'channels') return 'Channels';
  return section.name || section.id;
}

export function select(
  current: Selection,
  rows: Row[],
  row: Row,
  shift: boolean,
  eligible: (id: string) => boolean,
): Selection {
  const ids = new Set(current.ids);
  if (row.type === 'sectionHeading') {
    const members = row.channelIds?.filter(eligible) ?? [];
    const remove = members.every((id) => ids.has(id));
    for (const id of members) {
      if (remove) ids.delete(id);
      else ids.add(id);
    }
    return { ids };
  }
  const start = shift && current.anchor ? rows.findIndex((r) => r.key === current.anchor) : -1;
  const end = rows.indexOf(row);
  if (start >= 0 && end >= 0 && start !== end) {
    for (const entry of rows.slice(Math.min(start, end), Math.max(start, end) + 1)) {
      if (entry.type === 'channel' && eligible(entry.id)) ids.add(entry.id);
    }
    return { ids, anchor: current.anchor };
  }
  if (ids.has(row.id)) ids.delete(row.id);
  else ids.add(row.id);
  return { ids, anchor: ids.has(row.id) ? row.key : undefined };
}
