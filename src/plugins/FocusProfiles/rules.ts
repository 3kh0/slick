import type { ScheduleRule } from '../../shared/settings.ts';
import { activeUntil } from '../OfficeHours/schedule.ts';

export type Level = 'notify' | 'quiet' | 'hide';
export type Mode = 'allow' | 'hide';
export type RuleKind = 'channel' | 'section' | 'person' | 'mpim';
export type Rule = { kind: RuleKind; id: string; label: string; level: Level };
export type Window = { days: number[]; start: string; end: string };
export type ProfileStatus = { enabled: boolean; text: string; emoji: string; dnd: boolean };
/** A sidebar page by its row key in Slack's sidebar, like `Punreads`. */
export type PageId = string;
export type SidebarPage = { id: PageId; label: string };

export type Profile = {
  id: string;
  name: string;
  emoji: string;
  mode: Mode;
  rules: Rule[];
  allDms: Level | null;
  allMpims: Level | null;
  /** Sidebar pages to hide, and to block however they're opened. */
  pages: PageId[];
  /** Slack's grey focus theme while the profile is on, on this computer only. */
  grey: boolean;
  status: ProfileStatus;
  schedule: Window[];
};

export type MacSelection = { id: string; revision: string };
export type FocusState = {
  profiles: Profile[];
  active: string | null;
  scheduled: string | null;
  macFocus?: MacSelection & { manual?: boolean };
};

export type Conversation = { id: string; kind: 'channel' | 'dm' | 'mpim'; user?: string };
type Data = Record<string, any>;

export const LEVELS: { value: Level; label: string }[] = [
  { value: 'notify', label: 'Show and notify' },
  { value: 'quiet', label: 'Show, but don’t notify' },
  { value: 'hide', label: 'Hide' },
];

/** What the sidebar showed before Slick has seen it. */
export const DEFAULT_PAGES: SidebarPage[] = [
  { id: 'Punreads', label: 'Unread messages' },
  { id: 'Vall_threads', label: 'Threads' },
  { id: 'Pbrowse-huddles', label: 'Huddles' },
  { id: 'Pdrafts', label: 'Drafts & sent' },
  { id: 'Pbookmarks', label: 'Saved' },
  { id: 'unified_directory', label: 'Directories' },
];

// Profiles saved pages under these ids before the list came from the sidebar.
const LEGACY_PAGES: Record<string, PageId> = {
  unreads: 'Punreads',
  threads: 'Vall_threads',
  huddles: 'Pbrowse-huddles',
  drafts: 'Pdrafts',
  saved: 'Pbookmarks',
  directories: 'unified_directory',
};

// Most pages open a view with their row's key; these don't.
const PAGE_VIEWS: Record<PageId, readonly string[]> = {
  Pbookmarks: ['Pbookmarks', 'LaterList'],
  unified_directory: ['UnifiedDirectory'],
};

const PAGE_ID = /^[\w-]{1,64}$/;
const MAX_PAGES = 50;

export function pageLabel(id: PageId, known: readonly SidebarPage[] = DEFAULT_PAGES): string {
  const label = known.find((page) => page.id === id)?.label ?? DEFAULT_PAGES.find((page) => page.id === id)?.label;
  if (label) return label;
  const words = id
    .replace(/^[PV](?=[a-z][a-z0-9_-]*$)/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

export function coerceSidebarPages(value: unknown): SidebarPage[] | null {
  if (!Array.isArray(value)) return null;
  const pages = new Map<PageId, SidebarPage>();
  for (const page of value.slice(0, MAX_PAGES))
    if (record(page) && typeof page.id === 'string' && PAGE_ID.test(page.id) && !pages.has(page.id))
      pages.set(page.id, { id: page.id, label: text(page.label, 60) || pageLabel(page.id) });
  return pages.size ? [...pages.values()] : null;
}

export const pageForRow = (profile: Pick<Profile, 'pages'>, row: unknown): PageId | undefined =>
  typeof row === 'string' && profile.pages.includes(row) ? row : undefined;

export const pageForView = (profile: Pick<Profile, 'pages'>, view: unknown): PageId | undefined =>
  profile.pages.find((id) => (Object.hasOwn(PAGE_VIEWS, id) ? PAGE_VIEWS[id]! : [id]).includes(view as string));

function coercePages(value: unknown): PageId[] {
  if (!Array.isArray(value)) return [];
  const pages = new Set<PageId>();
  for (const each of value.slice(0, MAX_PAGES)) {
    const id = typeof each === 'string' ? (Object.hasOwn(LEGACY_PAGES, each) ? LEGACY_PAGES[each]! : each) : null;
    if (id && PAGE_ID.test(id)) pages.add(id);
  }
  return [...pages];
}

const MAX_PROFILES = 50;
const MAX_RULES = 5000;
const MAX_WINDOWS = 50;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CONVERSATION_ID = /^[CDG][A-Z0-9]+$/;
const USER_ID = /^[UW][A-Z0-9]+$/;
export const EMOJI = /^:[a-z0-9_+\-'.]+:(?::skin-tone-[2-6]:)?$/;

const record = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max: number, fallback = '') =>
  typeof value === 'string' ? value.slice(0, max) : fallback;
const level = (value: unknown): Level | null =>
  value === 'notify' || value === 'quiet' || value === 'hide' ? value : null;

export const isConversationId = (id: unknown): id is string => typeof id === 'string' && CONVERSATION_ID.test(id);
export const isUserId = (id: unknown): id is string => typeof id === 'string' && USER_ID.test(id);

export function newId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** "New profile", then "New profile 2" and so on, skipping names already taken. */
export function nextProfileName(profiles: readonly Pick<Profile, 'name'>[]): string {
  const taken = new Set(profiles.map((profile) => profile.name));
  for (let n = 1; ; n++) {
    const name = n === 1 ? 'New profile' : `New profile ${n}`;
    if (!taken.has(name)) return name;
  }
}

export function newProfile(name = 'New profile'): Profile {
  return {
    id: newId(),
    name,
    emoji: ':dart:',
    mode: 'allow',
    rules: [],
    allDms: null,
    allMpims: null,
    pages: [],
    grey: true,
    status: { enabled: false, text: '', emoji: '', dnd: false },
    schedule: [],
  };
}

/** The level a rule gets when it is first added to a profile in this mode. */
export const defaultRuleLevel = (mode: Mode): Level => (mode === 'allow' ? 'notify' : 'hide');

function coerceRule(value: unknown): Rule | null {
  if (!record(value)) return null;
  const kind = value.kind;
  const id = value.id;
  if (kind === 'person' ? !isUserId(id) : kind === 'section' ? typeof id !== 'string' || !id : !isConversationId(id))
    return null;
  if (kind !== 'person' && kind !== 'section' && kind !== 'channel' && kind !== 'mpim') return null;
  return { kind, id: id.slice(0, 64), label: text(value.label, 200, id), level: level(value.level) ?? 'notify' };
}

function coerceWindow(value: unknown): Window | null {
  if (!record(value) || !Array.isArray(value.days)) return null;
  if (typeof value.start !== 'string' || typeof value.end !== 'string') return null;
  if (!TIME.test(value.start) || !TIME.test(value.end)) return null;
  const days = [
    ...new Set(value.days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6)),
  ].toSorted((a, b) => a - b);
  return { days, start: value.start, end: value.end };
}

export function coerceProfile(value: unknown): Profile | null {
  if (!record(value) || typeof value.id !== 'string' || !value.id) return null;
  const seen = new Set<string>();
  const rules: Rule[] = [];
  for (const raw of Array.isArray(value.rules) ? value.rules.slice(0, MAX_RULES) : []) {
    const rule = coerceRule(raw);
    if (!rule || seen.has(`${rule.kind}:${rule.id}`)) continue;
    seen.add(`${rule.kind}:${rule.id}`);
    rules.push(rule);
  }
  const status = record(value.status) ? value.status : {};
  return {
    id: value.id.slice(0, 64),
    name: text(value.name, 60, 'Profile') || 'Profile',
    emoji: typeof value.emoji === 'string' && EMOJI.test(value.emoji) ? value.emoji : ':dart:',
    mode: value.mode === 'hide' ? 'hide' : 'allow',
    rules,
    allDms: level(value.allDms),
    allMpims: level(value.allMpims),
    pages: coercePages(value.pages),
    grey: value.grey !== false,
    status: {
      enabled: status.enabled === true,
      text: text(status.text, 100),
      emoji: typeof status.emoji === 'string' && EMOJI.test(status.emoji) ? status.emoji : '',
      dnd: status.dnd === true,
    },
    schedule: (Array.isArray(value.schedule) ? value.schedule.slice(0, MAX_WINDOWS) : [])
      .map(coerceWindow)
      .filter((window): window is Window => window !== null),
  };
}

export function coerceState(value: unknown): FocusState {
  const raw = record(value) ? value : {};
  const ids = new Set<string>();
  const profiles: Profile[] = [];
  for (const each of Array.isArray(raw.profiles) ? raw.profiles.slice(0, MAX_PROFILES) : []) {
    const profile = coerceProfile(each);
    if (!profile || ids.has(profile.id)) continue;
    ids.add(profile.id);
    profiles.push(profile);
  }
  const known = (id: unknown) => (typeof id === 'string' && ids.has(id) ? id : null);
  const state: FocusState = { profiles, active: known(raw.active), scheduled: known(raw.scheduled) };
  const focus = raw.macFocus;
  if (record(focus) && typeof focus.revision === 'string' && focus.revision) {
    if (known(focus.id)) {
      state.macFocus = { id: focus.id, revision: focus.revision.slice(0, 64) };
      if (focus.manual === true) state.macFocus.manual = true;
    } else if (!state.active && !focus.manual) {
      state.active = state.scheduled;
    }
  }
  return state;
}

export function classify(id: string, channel: Data | undefined): Conversation {
  if (channel?.is_im || (!channel && id.startsWith('D'))) return { id, kind: 'dm', user: channel?.user };
  if (channel?.is_mpim) return { id, kind: 'mpim' };
  return { id, kind: 'channel' };
}

/**
 * Section ids that contain each conversation, for the profile's section rules.
 * Slack lists no members for its default Channels and Direct messages sections:
 * they hold whatever no other section claims.
 */
export type Sections = { members: ReadonlyMap<string, readonly string[]>; channels?: string; dms?: string };

export const NO_SECTIONS: Sections = { members: new Map() };

/**
 * The most specific rule wins: the conversation (or the person, for a DM), then
 * a sidebar section holding it, then the all-DMs / all-group-DMs switch, and
 * finally the mode's default.
 */
export function resolveLevel(profile: Profile, conversation: Conversation, sections: Sections): Level {
  const { rules } = profile;
  const direct =
    conversation.kind === 'dm'
      ? rules.find(
          (rule) =>
            (rule.kind === 'person' && rule.id === conversation.user) ||
            (rule.kind === 'channel' && rule.id === conversation.id),
        )
      : rules.find((rule) => (rule.kind === 'channel' || rule.kind === 'mpim') && rule.id === conversation.id);
  if (direct) return direct.level;
  const fallback = conversation.kind === 'channel' ? sections.channels : sections.dms;
  const inSections = sections.members.get(conversation.id) ?? (fallback ? [fallback] : undefined);
  if (inSections?.length) {
    const section = rules.find((rule) => rule.kind === 'section' && inSections.includes(rule.id));
    if (section) return section.level;
  }
  if (conversation.kind === 'dm' && profile.allDms) return profile.allDms;
  if (conversation.kind === 'mpim' && profile.allMpims) return profile.allMpims;
  return profile.mode === 'allow' ? 'hide' : 'notify';
}

/** A person's level outside any particular DM, for people suggestions. */
export function personLevel(profile: Profile, user: string): Level {
  const rule = profile.rules.find((each) => each.kind === 'person' && each.id === user);
  if (rule) return rule.level;
  if (profile.allDms) return profile.allDms;
  return profile.mode === 'allow' ? 'hide' : 'notify';
}

/** Toggle a rule: add it at the mode's default level, or remove it. */
export function toggleRule(profile: Profile, rule: Omit<Rule, 'level'>): Profile {
  const exists = profile.rules.some((each) => each.kind === rule.kind && each.id === rule.id);
  return {
    ...profile,
    rules: exists
      ? profile.rules.filter((each) => !(each.kind === rule.kind && each.id === rule.id))
      : [...profile.rules, { ...rule, level: defaultRuleLevel(profile.mode) }],
  };
}

export const hasRule = (profile: Profile, kind: RuleKind, id: string) =>
  profile.rules.some((rule) => rule.kind === kind && rule.id === id);

/** Pull a conversation id out of whatever a notification thunk was given. */
export function notificationChannel(options: unknown): string | undefined {
  if (!record(options)) return undefined;
  const candidates = [
    options.message?.channel,
    options.channelId,
    options.channel_id,
    options.channel,
    options.channel?.id,
    options.item?.channel,
    options.item?.channelId,
    options.huddle?.channel_id,
    options.notification?.channel,
    options.notification?.channelId,
    options.modelObject?.id,
    typeof options.deeplink_url === 'string' ? /[?&]id=([^&]+)/.exec(options.deeplink_url)?.[1] : undefined,
  ];
  return candidates.find(isConversationId);
}

const asRule = (window: Window): ScheduleRule => ({ ...window, status: 'on' });

/** The first profile whose schedule covers `now`, if any. */
export function scheduledProfile(profiles: readonly Profile[], now: Date): string | null {
  for (const profile of profiles) {
    if (profile.schedule.length && activeUntil(profile.schedule.map(asRule), 'on', now)) return profile.id;
  }
  return null;
}

// Track schedule edges during a macOS Focus without overriding a manual choice.
export function applySchedule(
  state: FocusState,
  now: Date,
  selection: MacSelection | null = state.macFocus ?? null,
): FocusState {
  const scheduled = scheduledProfile(state.profiles, now);
  const previous = state.macFocus;
  if (selection && state.profiles.some((profile) => profile.id === selection.id)) {
    if (previous?.revision !== selection.revision || previous.id !== selection.id)
      return { ...state, active: selection.id, scheduled, macFocus: selection };
    return scheduled === state.scheduled ? state : { ...state, scheduled };
  }
  if (previous) {
    return { profiles: state.profiles, active: previous.manual ? state.active : scheduled, scheduled };
  }
  if (scheduled === state.scheduled) return state;
  if (scheduled) return { ...state, active: scheduled, scheduled };
  return { ...state, active: state.active === state.scheduled ? null : state.active, scheduled: null };
}

export function chooseProfile(state: FocusState, active: string | null): FocusState {
  if (!state.macFocus) return { ...state, active };
  return { ...state, active, macFocus: { ...state.macFocus, manual: true } };
}
