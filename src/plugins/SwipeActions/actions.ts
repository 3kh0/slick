export type Surface = 'channel' | 'thread' | 'activity';
export type CatalogEntry = { key: string; name: string; short?: string };
export type Catalog = { message: CatalogEntry[]; activity: CatalogEntry[] };

export const SURFACES: { id: Surface; title: string }[] = [
  { id: 'channel', title: 'Channels, DMs & Unreads' },
  { id: 'thread', title: 'Threads' },
  { id: 'activity', title: 'Activity' },
];

export const MESSAGE_SEEDS: CatalogEntry[] = [
  { key: 'msg:comment', name: 'Reply in thread', short: 'Reply' },
  { key: 'msg:add_reaction', name: 'Add reaction…', short: 'React' },
  { key: 'msg:share_message', name: 'Forward message…', short: 'Forward' },
  { key: 'msg:add_to_later_todos', name: 'Add to-do', short: 'To-do' },
  { key: 'msg:later', name: 'Add to saved', short: 'Save' },
  { key: 'msg:mark_unread', name: 'Mark unread', short: 'Unread' },
  { key: 'msg:remind_later', name: 'Add a reminder…', short: 'Remind' },
  { key: 'msg:subscribe', name: 'Turn notifications for replies on/off', short: 'Follow' },
  { key: 'msg:copy_link', name: 'Copy link' },
  { key: 'msg:copy_text', name: 'Copy message', short: 'Copy' },
  { key: 'msg:edit_message', name: 'Edit message', short: 'Edit' },
  { key: 'msg:pin', name: 'Pin to channel', short: 'Pin' },
  { key: 'msg:add_to_list', name: 'Add to list…', short: 'List' },
  { key: 'msg:delete_message', name: 'Delete message…', short: 'Delete' },
];

export const ACTIVITY_TOGGLES: Record<string, { name: string; elementNames?: RegExp; labels?: string[] }> = {
  read: { name: 'Mark as read / unread', elementNames: /^activity_mark_as_(un)?read$/ },
  follow: {
    name: 'Turn notifications for replies on/off',
    elementNames: /^activity_(stop|start)_following_thread$/,
  },
  todo: { name: 'Add / remove to-do', labels: ['Add to-do', 'Remove to-do'] },
  later: { name: 'Save for later / remove from Later', labels: ['Save for later', 'Remove from Later'] },
  mute: { name: 'Mute / unmute channel', elementNames: /^activity_(un)?mute$/ },
  // Slack only names these on some item types.
  split: { name: 'Open in split view', elementNames: /^activity_open_split_view$/, labels: ['Open in split view'] },
  window: { name: 'Open in new window', elementNames: /^activity_open_new_window$/, labels: ['Open in new window'] },
};

export const ACTIVITY_SEEDS: CatalogEntry[] = [
  { key: 'act:read', name: ACTIVITY_TOGGLES.read.name, short: 'Read' },
  { key: 'act:todo', name: ACTIVITY_TOGGLES.todo.name, short: 'To-do' },
  { key: 'act:later', name: ACTIVITY_TOGGLES.later.name, short: 'Later' },
  { key: 'act:activity_remind_me_twenty_min', name: 'Remind me in 20 minutes', short: '20 min' },
  { key: 'act:activity_remind_me_one_hour', name: 'Remind me in 1 hour', short: '1 hour' },
  { key: 'act:activity_remind_me_three_hours', name: 'Remind me in 3 hours', short: '3 hours' },
  { key: 'act:activity_remind_me_tomorrow', name: 'Remind me tomorrow', short: 'Tomorrow' },
  { key: 'act:activity_remind_me_next_week', name: 'Remind me next week', short: 'Next week' },
  { key: 'act:activity_remind_me_custom', name: 'Remind me… (custom)', short: 'Remind' },
  { key: 'act:follow', name: ACTIVITY_TOGGLES.follow.name, short: 'Follow' },
  { key: 'act:activity_copy_link', name: 'Copy link' },
  { key: 'act:activity_clear_all_before', name: 'Clear all before…', short: 'Clear all' },
  { key: 'act:activity_open_in_home', name: 'Open in home', short: 'Open' },
  { key: 'act:split', name: ACTIVITY_TOGGLES.split.name, short: 'Split view' },
  { key: 'act:window', name: ACTIVITY_TOGGLES.window.name, short: 'New window' },
  { key: 'act:mute', name: ACTIVITY_TOGGLES.mute.name, short: 'Mute' },
];

export const HOVER_SEEDS: CatalogEntry[] = [
  { key: 'hover:eraser', name: 'Clear notification', short: 'Clear' },
  { key: 'hover:check', name: 'Mark complete', short: 'Done' },
  { key: 'hover:clock', name: 'Reschedule…', short: 'Reschedule' },
];

const HOVER_SKIP = new Set(['mark-as-read', 'mark-as-unread', 'ellipsis-vertical-filled']);

export function hoverEntries(buttons: { icon: string; label: string }[]): CatalogEntry[] {
  return buttons
    .filter(({ icon, label }) => /^[\w-]{1,60}$/.test(icon) && label && !HOVER_SKIP.has(icon))
    .map(({ icon, label }) => ({ key: `hover:${icon}`, name: label }));
}

export const emptyCatalog = (): Catalog => ({ message: [], activity: [] });

const MAX_ENTRIES = 300;
const MAX_TEXT = 160;

export function coerceCatalog(value: unknown): Catalog {
  const catalog = emptyCatalog();
  if (!value || typeof value !== 'object') return catalog;
  for (const kind of ['message', 'activity'] as const) {
    const list = (value as Record<string, unknown>)[kind];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    for (const entry of list.slice(0, MAX_ENTRIES)) {
      if (!entry || typeof entry !== 'object') continue;
      const { key, name } = entry as Record<string, unknown>;
      if (typeof key !== 'string' || typeof name !== 'string' || !key || key.length > MAX_TEXT || seen.has(key))
        continue;
      seen.add(key);
      catalog[kind].push({ key, name: name.slice(0, MAX_TEXT) });
    }
  }
  return catalog;
}

export function mergeEntries(catalog: Catalog, kind: keyof Catalog, found: CatalogEntry[]): Catalog {
  const known = new Set(catalog[kind].map((entry) => entry.key));
  const seeds = new Set(
    (kind === 'message' ? MESSAGE_SEEDS : [...ACTIVITY_SEEDS, ...HOVER_SEEDS]).map((entry) => entry.key),
  );
  const added = found.filter((entry) => {
    if (!entry.key || known.has(entry.key) || seeds.has(entry.key)) return false;
    known.add(entry.key);
    return true;
  });
  if (!added.length) return catalog;
  return { ...catalog, [kind]: [...catalog[kind], ...added].slice(-MAX_ENTRIES) };
}

type MenuAction = {
  id?: unknown;
  appId?: unknown;
  name?: unknown;
  description?: unknown;
  submenuActions?: MenuAction[];
};

export function messageMenuEntries(groups: unknown): CatalogEntry[] {
  if (!Array.isArray(groups)) return [];
  const entries: CatalogEntry[] = [];
  const visit = (action: MenuAction, parent?: string) => {
    if (!action || typeof action.id !== 'string' || typeof action.name !== 'string') return;
    if (Array.isArray(action.submenuActions) && action.submenuActions.length) {
      for (const child of action.submenuActions) visit(child, action.name);
      return;
    }
    if (action.id === 'browse_apps') return;
    const app = typeof action.appId === 'string' ? action.appId : '';
    const label =
      app && typeof action.description === 'string' ? `${action.name} (${action.description})` : action.name;
    entries.push({
      key: app ? `app:${app}:${action.id}` : `msg:${action.id}`,
      name: parent && !app ? `${parent} › ${label}` : label,
    });
  };
  for (const group of groups) if (Array.isArray(group)) for (const action of group) visit(action);
  return entries;
}

export type TemplateItem = {
  type?: unknown;
  label?: unknown;
  className?: unknown;
  click?: unknown;
  submenu?: TemplateItem[];
  autoClogProps?: { elementName?: unknown };
};

export function* templateLeaves(template: unknown, parent?: string): Generator<[TemplateItem, string | undefined]> {
  if (!Array.isArray(template)) return;
  for (const item of template as TemplateItem[]) {
    if (!item || item.type === 'separator') continue;
    const label = typeof item.label === 'string' ? item.label : undefined;
    if (Array.isArray(item.submenu)) yield* templateLeaves(item.submenu, label);
    else if (typeof item.click === 'function') yield [item, parent];
  }
}

export const isActivityTemplate = (template: unknown): boolean =>
  Array.isArray(template) &&
  template.some((item: TemplateItem) => {
    if (!item || typeof item !== 'object') return false;
    const name = item.autoClogProps?.elementName;
    return (
      (typeof item.className === 'string' && item.className.includes('p-activity_item_context_menu__item')) ||
      (typeof name === 'string' && name.startsWith('activity_'))
    );
  });

function toggleFor(item: TemplateItem): string | undefined {
  const name = item.autoClogProps?.elementName;
  for (const [key, toggle] of Object.entries(ACTIVITY_TOGGLES)) {
    if (toggle.elementNames && typeof name === 'string' && toggle.elementNames.test(name)) return key;
    if (toggle.labels && typeof item.label === 'string' && toggle.labels.includes(item.label)) return key;
  }
  return undefined;
}

export function activityKey(item: TemplateItem): string | undefined {
  const toggle = toggleFor(item);
  if (toggle) return `act:${toggle}`;
  const name = item.autoClogProps?.elementName;
  if (typeof name === 'string' && name) return `act:${name}`;
  return typeof item.label === 'string' && item.label ? `actlabel:${item.label}` : undefined;
}

export function activityMenuEntries(template: unknown): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const [item, parent] of templateLeaves(template)) {
    const key = activityKey(item);
    if (!key || typeof item.label !== 'string') continue;
    const toggle = key.startsWith('act:') ? ACTIVITY_TOGGLES[key.slice(4)] : undefined;
    entries.push({ key, name: toggle?.name ?? (parent ? `${parent} › ${item.label}` : item.label) });
  }
  return entries;
}

export function findTemplateItem(template: unknown, key: string): TemplateItem | undefined {
  for (const [item] of templateLeaves(template)) if (activityKey(item) === key) return item;
  return undefined;
}

export type ParsedAction =
  | { kind: 'none' }
  | { kind: 'message'; id: string }
  | { kind: 'app'; appId: string; id: string }
  | { kind: 'react'; emoji: string }
  | { kind: 'activity'; key: string }
  | { kind: 'hover'; icon: string };

export function parseAction(value: unknown): ParsedAction {
  if (typeof value !== 'string' || !value) return { kind: 'none' };
  const colon = value.indexOf(':');
  const prefix = value.slice(0, colon);
  const rest = value.slice(colon + 1);
  if (colon < 1 || !rest) return { kind: 'none' };
  switch (prefix) {
    case 'msg':
      return { kind: 'message', id: rest };
    case 'app': {
      const split = rest.indexOf(':');
      return split > 0 && split < rest.length - 1
        ? { kind: 'app', appId: rest.slice(0, split), id: rest.slice(split + 1) }
        : { kind: 'none' };
    }
    case 'react': {
      const emoji = normalizeEmoji(rest);
      return emoji ? { kind: 'react', emoji } : { kind: 'none' };
    }
    case 'act':
    case 'actlabel':
      return { kind: 'activity', key: value };
    case 'hover':
      return /^[\w-]{1,60}$/.test(rest) ? { kind: 'hover', icon: rest } : { kind: 'none' };
    default:
      return { kind: 'none' };
  }
}

export function normalizeEmoji(text: string): string {
  const name = text.trim().replace(/^:+|:+$/g, '');
  return /^[\w+\-']{1,100}(::skin-tone-[2-6])?$/.test(name) ? name : '';
}

export function actionLabel(value: string, catalog: Catalog): string {
  const parsed = parseAction(value);
  if (parsed.kind === 'none') return '';
  if (parsed.kind === 'react') return `:${parsed.emoji}:`;
  const entry = [...MESSAGE_SEEDS, ...ACTIVITY_SEEDS, ...HOVER_SEEDS, ...catalog.message, ...catalog.activity].find(
    (item) => item.key === value,
  );
  if (entry?.short) return entry.short;
  if (entry) return entry.name.replace(/^.* › /, '').replace(/…$/, '');
  if (parsed.kind === 'activity') return parsed.key.replace(/^act(label)?:/, '').replaceAll('_', ' ');
  if (parsed.kind === 'hover') return parsed.icon.replaceAll('-', ' ');
  return parsed.id.replaceAll('_', ' ');
}

export type Look = { icon: string; color: string };

const LOOKS: [RegExp, Look][] = [
  [/^msg:(comment|quote_reply)$/, { icon: 'reply', color: '#1d9bd1' }],
  [/^hover:eraser$/, { icon: 'clear', color: '#e01e5a' }],
  [/^hover:check$/, { icon: 'check', color: '#2bac76' }],
  [/^hover:clock$/, { icon: 'clock', color: '#7c3085' }],
  [/^msg:(later|star|save)$|^act:later$/, { icon: 'bookmark', color: '#e01e5a' }],
  [/^msg:add_to_later_todos$|^act:todo$/, { icon: 'check', color: '#2bac76' }],
  [/^msg:mark_(thread_)?unread$|^act:read$/, { icon: 'unread', color: '#e8912d' }],
  [/^msg:share_message$/, { icon: 'forward', color: '#2bac76' }],
  [/^msg:copy_link$|_copy_link$/, { icon: 'link', color: '#616061' }],
  [/^msg:copy_text$/, { icon: 'copy', color: '#616061' }],
  [/^msg:remind|remind_me/, { icon: 'clock', color: '#7c3085' }],
  [/^msg:(add_reaction)$|^react:/, { icon: 'emoji', color: '#ecb22e' }],
  [/^msg:delete_message$/, { icon: 'trash', color: '#e01e5a' }],
  [/^msg:edit_message$/, { icon: 'edit', color: '#1264a3' }],
  [/^msg:pin$/, { icon: 'pin', color: '#e8912d' }],
  [/^msg:subscribe$|^act:(follow|mute)$/, { icon: 'bell', color: '#1264a3' }],
  [/open|^act:(split|window)$/, { icon: 'open', color: '#1264a3' }],
];

export function actionLook(value: string): Look {
  for (const [test, look] of LOOKS) if (test.test(value)) return look;
  return { icon: 'bolt', color: '#616061' };
}
