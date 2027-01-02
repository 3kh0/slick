import type { SlackMember } from '$slick';

export type MenuAction = {
  key?: string;
  label?: unknown;
  type?: string;
  template?: MenuAction[];
  autoClogProps?: { label?: unknown };
  click?: (event?: unknown) => unknown;
  show?: boolean;
  disabled?: boolean;
};
export type ActionEntry = { id: string; name: string };

export const OWN_ACTIONS: ActionEntry[] = [
  { id: 'copy', name: 'Copy text…' },
  { id: 'link', name: 'Open a link…' },
];

export const SLACK_ACTIONS: ActionEntry[] = [
  { id: 'menu:profile', name: 'View profile' },
  { id: 'menu:message', name: 'Message them' },
  { id: 'menu:vip', name: 'Add to or remove from VIP' },
  { id: 'menu:share', name: 'Share contact' },
  { id: 'menu:copy_name', name: 'Copy name' },
  { id: 'menu:copy_display_name', name: 'Copy display name' },
  { id: 'menu:copy_link', name: 'Copy link' },
];

const DEFAULT_ICONS: Record<string, string> = {
  copy: 'copy',
  link: 'link',
  'menu:profile': 'user',
  'menu:message': 'message',
  'menu:vip': 'star',
  'menu:share': 'user',
  'menu:copy_name': 'copy',
  'menu:copy_display_name': 'copy',
  'menu:copy_link': 'copy',
};
export const iconFor = (action: string): string => DEFAULT_ICONS[action] ?? 'bolt';

/**
 * Names each item of the menu Slack opens when you right-click a person. Four of Slack's own have
 * only a translated label, so those are known by where they sit around "Copy display name", or by
 * being the first two in a row when it's missing, as it is for deactivated members.
 */
export function menuActions(template: unknown): Map<string, MenuAction> {
  const found = new Map<string, MenuAction>();
  if (!Array.isArray(template)) return found;
  const items = template.filter((item): item is MenuAction => !!item && typeof item === 'object');
  const unnamed = (item: MenuAction | undefined): boolean =>
    !!item && !item.type && !item.key && !item.autoClogProps?.label;
  const pivot = items.findIndex((item) => item.key === 'copy_display_name');
  const copyName =
    pivot === -1 ? items.findIndex((item, index) => unnamed(item) && unnamed(items[index + 1])) : pivot - 1;
  const copyLink = pivot === -1 ? copyName + 1 : pivot + 1;

  items.forEach((item, index) => {
    if (item.type && item.type !== 'submenu') return;
    let id: string | undefined;
    const logged = item.autoClogProps?.label;
    if (logged === 'add_priority_user' || logged === 'remove_priority_user') id = 'vip';
    else if (item.key) id = item.key;
    else if (typeof logged === 'string') id = logged;
    else if (index === 0) id = 'profile';
    else if (copyName > 0 && index === copyName) id = 'copy_name';
    else if (copyName > 0 && index === copyLink) id = 'copy_link';
    else if (index < copyName) id = 'share';
    else if (typeof item.label === 'string') id = `label:${item.label}`;
    if (id && item.show !== false && !found.has(`menu:${id}`)) found.set(`menu:${id}`, item);
  });
  return found;
}

const SLACK_IDS = new Set(SLACK_ACTIONS.map((action) => action.id));

/** What plugins added to that menu. */
export function pluginActions(template: unknown): ActionEntry[] {
  const entries: ActionEntry[] = [];
  for (const [id, item] of menuActions(template))
    if (!SLACK_IDS.has(id) && typeof item.label === 'string' && item.label) entries.push({ id, name: item.label });
  return entries;
}

export function mergeActions(before: ActionEntry[], found: ActionEntry[]): ActionEntry[] {
  const known = new Set(before.map((entry) => entry.id));
  const added = found.filter((entry) => !known.has(entry.id));
  return added.length ? [...before, ...added] : before;
}

export function actionName(action: string, text: string, source?: ActionEntry[] | MenuAction): string {
  if (action === 'copy') return text.trim() === '{id}' ? 'Copy ID' : 'Copy';
  if (action === 'link') return 'Open link';
  const label = Array.isArray(source) ? source.find((entry) => entry.id === action)?.name : source?.label;
  if (typeof label === 'string' && label) return label.replace(/…$/, '');
  return SLACK_ACTIONS.find((entry) => entry.id === action)?.name ?? 'Run';
}

/** Someone else whose menu shows what plugins add for other people. */
export function someoneElse(members: Iterable<SlackMember | undefined>, self: string | undefined): string | undefined {
  for (const member of members)
    if (member?.id && member.id !== self && member.id !== 'USLACKBOT' && !member.is_bot && !member.deleted)
      if (!member.isUnknown && !member.isNonExistent) return member.id;
  return undefined;
}
