export const BIG = { min: 12, max: 24 };
export const SMALL = { min: 9, max: 18 };
export const GAP = { min: 2, max: 16 };
export const CUSTOM = { min: 9, max: 24 };
export const CUT = { min: 8, max: 60 };
export const MAX_ITEMS = 40;
const MAX_TEXT = 200;

export type Options = {
  size: 'big' | 'small' | 'custom';
  px: number;
  weight: '400' | '700' | '900';
  /** `normal`, `muted`, `link` or a hex color. */
  color: string;
  wrap: 'none' | 'paren' | 'custom';
  before: string;
  after: string;
  onHover: boolean;
  notMine: boolean;
  click: 'none' | 'profile';
  nickname: boolean;
  part: 'full' | 'first' | 'short';
  hideSame: boolean;
  at: boolean;
  max: number;
  moment: 'sent' | 'now';
  clock: '12' | '24';
  guests: boolean;
  status: 'emoji' | 'text' | 'both';
  active: boolean;
  vip: boolean;
  app: boolean;
  via: boolean;
  celebration: boolean;
  format: 'slack' | 'plain' | 'relative' | 'dated' | 'full';
  char: string;
  text: string;
  action: string;
  url: string;
  face: 'icon' | 'text' | 'both';
  icon: string;
  label: string;
};

export const ICONS: readonly string[] = ['copy', 'user', 'message', 'link', 'star', 'image', 'bolt'];
export const SEPARATORS: readonly string[] = ['·', '|', '—', '/'];

const CHOICES: { [K in keyof Options]?: readonly Options[K][] } = {
  size: ['big', 'small', 'custom'],
  weight: ['400', '700', '900'],
  wrap: ['none', 'paren', 'custom'],
  click: ['none', 'profile'],
  part: ['full', 'first', 'short'],
  moment: ['sent', 'now'],
  clock: ['12', '24'],
  status: ['emoji', 'text', 'both'],
  format: ['slack', 'plain', 'relative', 'dated', 'full'],
  face: ['icon', 'text', 'both'],
  char: SEPARATORS,
  icon: ICONS,
};
const RANGES: Partial<Record<keyof Options, { min: number; max: number }>> = { px: CUSTOM, max: CUT };

const BASE: Options = {
  size: 'small',
  px: 14,
  weight: '400',
  color: 'muted',
  wrap: 'none',
  before: '',
  after: '',
  onHover: false,
  notMine: false,
  click: 'none',
  nickname: true,
  part: 'full',
  hideSame: true,
  at: true,
  max: 24,
  moment: 'sent',
  clock: '12',
  guests: false,
  status: 'emoji',
  active: false,
  vip: true,
  app: true,
  via: true,
  celebration: true,
  format: 'slack',
  char: '·',
  text: '',
  action: 'copy',
  url: 'https://example.com/users/{id}',
  face: 'icon',
  icon: 'copy',
  label: '',
};

export type ItemType =
  | 'display'
  | 'full'
  | 'username'
  | 'id'
  | 'pronouns'
  | 'title'
  | 'localTime'
  | 'role'
  | 'status'
  | 'presence'
  | 'badges'
  | 'time'
  | 'separator'
  | 'template'
  | 'button'
  | 'push';

export const DEFAULTS: Record<ItemType, Partial<Options>> = {
  display: { size: 'big', weight: '900', color: 'normal' },
  full: { wrap: 'paren' },
  username: {},
  id: {},
  pronouns: {},
  title: {},
  localTime: {},
  role: {},
  status: { size: 'big', max: 20 },
  presence: {},
  badges: { size: 'big' },
  time: {},
  separator: {},
  template: { text: '{first} ({pronouns})' },
  button: { text: '{id}', onHover: true },
  push: {},
};

/** Items a header can hold more than one of. */
export const REPEATABLE: ReadonlySet<ItemType> = new Set(['separator', 'template', 'button']);

export type Item = { id: number; type: ItemType; options: Options };
export type Layout = { big: number; small: number; gap: number; fit: 'wrap' | 'cut'; items: Item[] };

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

function coerceOption(key: keyof Options, value: unknown, fallback: Options[keyof Options]): Options[keyof Options] {
  if (value === undefined) return fallback;
  const choices: readonly unknown[] | undefined = CHOICES[key];
  if (choices) return choices.includes(value) ? (value as string) : fallback;
  const range = RANGES[key];
  if (range) return clamp(value, range, fallback as number);
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : fallback;
  if (typeof value !== 'string') return fallback;
  if (key === 'color') return /^(normal|muted|link|#[0-9a-f]{6})$/i.test(value) ? value : fallback;
  return value.slice(0, MAX_TEXT);
}

export function makeItem(id: number, type: ItemType, options: Record<string, unknown> = {}): Item {
  const defaults = { ...BASE, ...DEFAULTS[type] };
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(defaults) as (keyof Options)[])
    next[key] = coerceOption(key, options[key], defaults[key]);
  return { id, type, options: next as Options };
}

function slackHeader(extra?: 'full' | 'pronouns' | 'localTime'): Item[] {
  const items: Item[] = [];
  const add = (type: ItemType, options?: Partial<Options>) => items.push(makeItem(items.length + 1, type, options));
  add('display');
  if (extra === 'full' || extra === 'pronouns') add(extra, { wrap: 'paren' });
  add('status');
  add('badges');
  add('time');
  if (extra === 'localTime') {
    add('separator');
    add('localTime');
  }
  return items;
}

export const PRESETS: readonly { name: string; items: Item[] }[] = [
  { name: 'Slack default', items: slackHeader() },
  { name: 'Both names', items: slackHeader('full') },
  { name: 'Pronouns', items: slackHeader('pronouns') },
  { name: 'Local time', items: slackHeader('localTime') },
];

export const DEFAULT_LAYOUT: Layout = { big: 15, small: 12, gap: 7, fit: 'wrap', items: PRESETS[0].items };

export function parseLayout(text: unknown): Layout {
  if (typeof text !== 'string' || !text) return DEFAULT_LAYOUT;
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return DEFAULT_LAYOUT;
  }
  if (!record(stored) || !Array.isArray(stored.items)) return DEFAULT_LAYOUT;

  const items: Item[] = [];
  const used = new Set<ItemType>();
  for (const entry of stored.items) {
    if (items.length >= MAX_ITEMS) break;
    if (!record(entry) || typeof entry.type !== 'string' || !Object.hasOwn(DEFAULTS, entry.type)) continue;
    const type = entry.type as ItemType;
    if (used.has(type) && !REPEATABLE.has(type)) continue;
    used.add(type);
    items.push(makeItem(items.length + 1, type, entry));
  }
  return {
    big: clamp(stored.big, BIG, DEFAULT_LAYOUT.big),
    small: clamp(stored.small, SMALL, DEFAULT_LAYOUT.small),
    gap: clamp(stored.gap, GAP, DEFAULT_LAYOUT.gap),
    fit: stored.fit === 'cut' ? 'cut' : 'wrap',
    items,
  };
}

/** Only what differs from the defaults, so a new default reaches layouts that never touched it. */
export function serializeLayout({ items, ...rest }: Layout): string {
  return JSON.stringify({
    ...rest,
    items: items.map(({ type, options }) => {
      const defaults: Options = { ...BASE, ...DEFAULTS[type] };
      const changed = Object.entries(options).filter(([key, value]) => value !== defaults[key as keyof Options]);
      return { type, ...Object.fromEntries(changed) };
    }),
  });
}

export const nextId = (items: Item[]): number => Math.max(0, ...items.map((item) => item.id)) + 1;

export function moveItem(items: Item[], id: number, to: number): Item[] {
  const from = items.findIndex((item) => item.id === id);
  if (from === -1 || to < 0 || to >= items.length || to === from) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export type Showing = 'hidden' | 'hover' | 'shown';

function showSeparators(items: Item[], result: Map<number, Showing>, state: 'shown' | 'hover') {
  let seen = false;
  let pending: number | undefined;
  for (const item of items) {
    if (item.type === 'push') {
      seen = false;
      pending = undefined;
    } else if (item.type === 'separator') {
      if (seen) pending ??= item.id;
    } else if (result.get(item.id) === 'shown' || (state === 'hover' && result.get(item.id) === 'hover')) {
      if (pending !== undefined) result.set(pending, state);
      pending = undefined;
      seen = true;
    }
  }
}

/** A separator needs something on both sides, and one beside a hover-only item waits for the hover too. */
export function arrange(items: Item[], visible: (item: Item) => boolean): Map<number, Showing> {
  const result = new Map<number, Showing>();
  let separators = false;
  for (const item of items) {
    const { id, type, options } = item;
    if (type === 'push') result.set(id, 'shown');
    else if (type === 'separator') {
      result.set(id, 'hidden');
      separators = true;
    } else result.set(id, !visible(item) ? 'hidden' : options.onHover ? 'hover' : 'shown');
  }
  if (separators) {
    showSeparators(items, result, 'hover');
    showSeparators(items, result, 'shown');
  }
  return result;
}

const NAMES: ReadonlySet<ItemType> = new Set(['display', 'full', 'username', 'template', 'id']);

/** A bot must not pass for a person, so its tag comes back beside the name when Badges was removed. */
export function withAppTag(items: Item[]): Item[] {
  if (items.some((item) => item.type === 'badges')) return items;
  const tag = makeItem(0, 'badges', { vip: false, celebration: false });
  const name = items.findIndex((item) => NAMES.has(item.type));
  return [...items.slice(0, name + 1), tag, ...items.slice(name + 1)];
}
