import type { ScheduleRule } from '../../shared/settings.ts';
import { activeUntil } from '../OfficeHours/schedule.ts';

export type Level = 'notify' | 'quiet' | 'hide';
export type Mode = 'allow' | 'hide';
export type RuleKind = 'channel' | 'section' | 'person' | 'mpim';
export type Rule = { kind: RuleKind; id: string; label: string; level: Level };
export type Window = { days: number[]; start: string; end: string };
export type ProfileStatus = { enabled: boolean; text: string; emoji: string; dnd: boolean };

export type Profile = {
  id: string;
  name: string;
  emoji: string;
  mode: Mode;
  rules: Rule[];
  allDms: Level | null;
  allMpims: Level | null;
  status: ProfileStatus;
  schedule: Window[];
};

export type FocusState = { profiles: Profile[]; active: string | null; scheduled: string | null };

export type Conversation = { id: string; kind: 'channel' | 'dm' | 'mpim'; user?: string };
type Data = Record<string, any>;

export const LEVELS: { value: Level; label: string }[] = [
  { value: 'notify', label: 'Show and notify' },
  { value: 'quiet', label: 'Show, but don’t notify' },
  { value: 'hide', label: 'Hide' },
];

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

export function newProfile(name = 'Work'): Profile {
  return {
    id: newId(),
    name,
    emoji: ':dart:',
    mode: 'allow',
    rules: [],
    allDms: null,
    allMpims: null,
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
  return { profiles, active: known(raw.active), scheduled: known(raw.scheduled) };
}

export function classify(id: string, channel: Data | undefined): Conversation {
  if (channel?.is_im || (!channel && id.startsWith('D'))) return { id, kind: 'dm', user: channel?.user };
  if (channel?.is_mpim) return { id, kind: 'mpim' };
  return { id, kind: 'channel' };
}

/** Section ids that contain each conversation, for the profile's section rules. */
export type Sections = ReadonlyMap<string, readonly string[]>;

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
  const inSections = sections.get(conversation.id);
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

/**
 * Follow the schedule only when it changes, so a profile picked by hand stays
 * until the next scheduled start or end.
 */
export function applySchedule(state: FocusState, now: Date): FocusState {
  const scheduled = scheduledProfile(state.profiles, now);
  if (scheduled === state.scheduled) return state;
  if (scheduled) return { ...state, active: scheduled, scheduled };
  return { ...state, active: state.active === state.scheduled ? null : state.active, scheduled: null };
}

const COUNT = /count|unread|mention|highlight/i;
const MENTIONS = /mention|highlight/i;
const UNREAD = /unread/i;

/** A copy of an unread-count entry with every count cleared. */
export function clearCounts<T>(entry: T): T {
  if (!record(entry)) return entry;
  let out: Data | undefined;
  for (const [key, value] of Object.entries(entry)) {
    if (!COUNT.test(key)) continue;
    const cleared = typeof value === 'number' ? 0 : typeof value === 'boolean' ? false : value;
    if (cleared === value) continue;
    out ??= { ...entry };
    out[key] = cleared;
  }
  return (out ?? entry) as T;
}

/** What one entry contributes to the totals Slack shows on the favicon and dock. */
export function countContribution(entry: unknown): { mentions: number; unread: boolean } {
  if (!record(entry)) return { mentions: 0, unread: false };
  let mentions = 0;
  let unread = false;
  for (const [key, value] of Object.entries(entry)) {
    if (typeof value === 'number' && MENTIONS.test(key)) mentions = Math.max(mentions, value);
    if (UNREAD.test(key) && (value === true || (typeof value === 'number' && value > 0))) unread = true;
  }
  return { mentions, unread: unread || mentions > 0 };
}
