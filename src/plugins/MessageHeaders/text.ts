import type { SlackMember } from '$slick';
import { localTime, messageTime, otherLocalTime } from '../LocalTime/format.ts';
import type { Item, Options } from './layout.ts';

const DAY = 86_400_000;
const NEW_HIRE_DAYS = 14;
const ANNIVERSARY_DAYS = 3;

/** What the header knows about a sender. Blank text means there's nothing to show. */
export type Facts = {
  /** The person, or the bot when there isn't one. */
  id: string;
  /** False for bots and Slackbot, which have no name, title or time zone of their own. */
  person: boolean;
  self: boolean;
  /** The name Slack shows, nickname included. */
  shownName: string;
  /** The same name without a nickname. */
  ownName: string;
  fullName: string;
  firstName: string;
  lastName: string;
  username: string;
  pronouns: string;
  title: string;
  zone: string;
  viewerZone: string;
  role: string;
  statusEmoji: string;
  /** As Slack stores it, with HTML escapes and emoji codes. */
  statusText: string;
  /** In a huddle that Slack draws with an icon of its own, beside the status. */
  huddle: boolean;
  active: boolean;
  sentAt: number | undefined;
  /** The viewer's own clock preference. */
  time24: boolean;
};

const clean = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

export const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function cut(text: string, max: number): string {
  const letters = [...text];
  return letters.length > max ? `${letters.slice(0, max).join('').trimEnd()}…` : text;
}

/** Cuts a status by what it draws, so an escape or an emoji code counts once and stays whole. */
export function cutStatus(text: string, max: number): string {
  const letters = text.match(/&(?:amp|lt|gt);|:[^\s:&]+:(?::skin-tone-\d:)?|./gsu) ?? [];
  return letters.length > max ? `${letters.slice(0, max).join('').trimEnd()}…` : text;
}

const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function roleOf(member: SlackMember | undefined): string {
  if (member?.is_restricted || member?.is_ultra_restricted) return 'Guest';
  if (member?.is_primary_owner || member?.is_owner) return 'Owner';
  return member?.is_admin ? 'Admin' : '';
}

export type StatusContext = {
  /** What Slack shows by itself while someone is off work or focusing. */
  automatic?: { type?: string; emoji?: string; text?: string };
  /** Slack draws huddles apart from the status. */
  separateHuddles?: boolean;
};
type Status = { emoji: string; text: string; huddle: boolean };

/** The status Slack would draw, including the ones it sets itself. */
export function statusOf(
  member: SlackMember | undefined,
  now: number,
  { automatic, separateHuddles = false }: StatusContext = {},
): Status {
  const profile = member?.profile;
  const emoji = clean(profile?.status_emoji).replace(/^:|:$/g, '');
  const text = clean(profile?.status_text);
  const expires = Number(profile?.status_expiration) || 0;
  const huddleEnds = Number(profile?.huddle_state_expiration_ts) || 0;
  const inHuddle = profile?.huddle_state === 'in_a_huddle' && huddleEnds * 1000 > now;
  const huddle = separateHuddles && inHuddle && !!profile?.huddle_state_channel_id;

  if ((emoji || text) && expires && expires * 1000 <= now) return { emoji: '', text: '', huddle };
  if (!emoji && !profile?.status_text_canonical) {
    if (inHuddle && !separateHuddles) return { emoji: 'headphones', text: 'In a huddle', huddle };
    if (automatic?.type) {
      const offWork = automatic.type === 'scheduled_dnd';
      return {
        emoji: automatic.emoji || (offWork ? 'mantelpiece_clock' : 'telescope'),
        text: automatic.text || (offWork ? 'Outside work hours' : 'In focus mode'),
        huddle,
      };
    }
  }
  return { emoji, text, huddle };
}

export type Sender = { id: string; person: boolean; name: string; ts?: unknown };
export type Viewer = { id: string | undefined; zone: unknown; time24: boolean };

/** `raw` is the member as Slack stores them, so a nickname can sit next to the real name. */
export function factsOf(
  sender: Sender,
  member: SlackMember | undefined,
  raw: SlackMember | undefined,
  viewer: Viewer,
  active: boolean,
  now: number,
  statusContext?: StatusContext,
): Facts {
  const own = raw ?? member;
  const profile = own?.profile;
  const details = member?.profile;
  const fullName = clean(profile?.real_name) || clean(own?.real_name);
  const words = fullName.split(' ');
  const status = sender.person ? statusOf(member, now, statusContext) : { emoji: '', text: '', huddle: false };
  return {
    id: sender.id,
    person: sender.person,
    self: sender.id === viewer.id,
    shownName: sender.name,
    ownName: (sender.person && (clean(profile?.display_name) || fullName)) || sender.name,
    fullName: sender.person ? fullName : '',
    firstName: sender.person ? clean(profile?.first_name) || words[0] : '',
    lastName: sender.person ? clean(profile?.last_name) || (words.length > 1 ? words[words.length - 1] : '') : '',
    username: sender.person ? clean(own?.name) : '',
    pronouns: sender.person ? clean(details?.pronouns) : '',
    title: sender.person ? clean(details?.title) : '',
    zone: sender.person ? clean(member?.tz) : '',
    viewerZone: clean(viewer.zone) || systemZone,
    role: sender.person ? roleOf(member) : '',
    statusEmoji: status.emoji,
    statusText: status.text,
    huddle: status.huddle,
    active,
    sentAt: messageTime(sender.ts),
    time24: viewer.time24,
  };
}

export const TOKENS = ['display', 'full', 'first', 'username', 'pronouns', 'title', 'time', 'id'] as const;
export type Token = (typeof TOKENS)[number];

export function tokenValue(token: string, facts: Facts): string | undefined {
  switch (token as Token) {
    case 'display':
      return facts.shownName;
    case 'full':
      return facts.fullName || facts.shownName;
    case 'first':
      return facts.firstName || facts.shownName;
    case 'username':
      return facts.username;
    case 'pronouns':
      return facts.pronouns;
    case 'title':
      return facts.title;
    case 'time':
      return facts.sentAt === undefined ? '' : localTime(facts.viewerZone, !facts.time24, facts.sentAt);
    case 'id':
      return facts.id;
    default:
      return undefined;
  }
}

const TOKEN = /\{(\w+)\}/g;

/** Blank when every token in it was blank; brackets left empty by a blank token go too. */
export function fillTemplate(template: string, facts: Facts): string {
  let blanks = 0;
  let filled = 0;
  let text = template.replace(TOKEN, (match, token: string) => {
    const value = tokenValue(token, facts);
    if (value === undefined) return match;
    if (value) filled++;
    else blanks++;
    return value;
  });
  if (blanks && !filled) return '';
  if (blanks) text = text.replace(/\(\s*\)|\[\s*\]/g, '');
  return clean(text);
}

/** Undefined unless it's a web address with every token filled in. */
export function fillLink(template: string, facts: Facts): string | undefined {
  let complete = true;
  const filled = template.trim().replace(TOKEN, (match, token: string) => {
    const value = tokenValue(token, facts);
    if (value === undefined) return match;
    if (!value) complete = false;
    return encodeURIComponent(value);
  });
  if (!complete) return undefined;
  try {
    const url = new URL(filled);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function fullNameText(options: Options, facts: Facts): string {
  const { fullName, firstName, lastName } = facts;
  const short = options.part === 'short' && lastName ? `${firstName} ${[...lastName][0]}.` : firstName;
  const text = options.part === 'full' ? fullName : short;
  const display = options.nickname ? facts.shownName : facts.ownName;
  return options.hideSame && (same(fullName, display) || same(text, display)) ? '' : text;
}

function localTimeText(options: Options, facts: Facts, now: number): string {
  const at = options.moment === 'now' ? now : facts.sentAt;
  if (at === undefined || !facts.zone) return '';
  const twelve = options.clock === '12';
  const text = options.hideSame
    ? otherLocalTime(facts.zone, facts.viewerZone, twelve, at)
    : localTime(facts.zone, twelve, at);
  return text && `${text} for them`;
}

/** The text of an item that is nothing but text, before anything is put around it. */
export function textOf({ type, options }: Pick<Item, 'type' | 'options'>, facts: Facts, now: number): string {
  switch (type) {
    case 'display':
      return options.nickname ? facts.shownName : facts.ownName;
    case 'full':
      return facts.fullName && fullNameText(options, facts);
    case 'username':
      return facts.username && `${options.at ? '@' : ''}${facts.username}`;
    case 'id':
      return facts.id;
    case 'pronouns':
      return cut(facts.pronouns, 40);
    case 'title':
      return cut(facts.title, options.max);
    case 'localTime':
      return localTimeText(options, facts, now);
    case 'role':
      return options.guests && facts.role !== 'Guest' ? '' : facts.role;
    case 'template':
      return fillTemplate(options.text, facts);
    default:
      return '';
  }
}

export type Celebration = { type: 'new' } | { type: 'years'; years: number };

/** Slack's own rule for its "New hire" and "2 years" tags. */
export function celebrationOf(startDate: unknown, now = new Date()): Celebration | undefined {
  const parts = typeof startDate === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate) : null;
  if (!parts) return undefined;
  const start = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  const days = Math.trunc((now.getTime() - start.getTime()) / DAY);
  const years = Math.round(days / 365.25);
  if (years <= 0) return days <= NEW_HIRE_DAYS ? { type: 'new' } : undefined;
  const thisDayThen = new Date(now);
  thisDayThen.setFullYear(start.getFullYear());
  const away = Math.trunc(Math.abs(thisDayThen.getTime() - start.getTime()) / DAY);
  return away <= ANNIVERSARY_DAYS ? { type: 'years', years } : undefined;
}

export function celebrationText(celebration: Celebration): { text: string; tip: string; emoji: string } {
  if (celebration.type === 'new') return { text: 'New hire', tip: 'Welcome to the team!', emoji: 'wave' };
  const text = `${celebration.years} year${celebration.years === 1 ? '' : 's'}`;
  return { text, tip: `Wow! Congrats on ${text}.`, emoji: 'tada' };
}
