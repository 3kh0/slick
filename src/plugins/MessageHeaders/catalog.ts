import { CUT, type Item, type ItemType, type Options, SEPARATORS } from './layout.ts';
import { cutStatus, type Facts, textOf, type Token, tokenValue } from './text.ts';

type Key = keyof Options;
export type Field =
  | { kind: 'toggle'; key: Key; label: string; when?: (options: Options, context: EditorContext) => boolean }
  | { kind: 'choice'; key: Key; label: string; options: [string, string][]; when?: (options: Options) => boolean }
  | { kind: 'select'; key: Key; label: string; options: [string, string][]; when?: undefined }
  | { kind: 'range'; key: Key; label: string; min: number; max: number; when?: (options: Options) => boolean }
  | { kind: 'template'; key: Key; label: string; tokens: Token[]; when?: (options: Options) => boolean }
  | { kind: 'action'; key: Key; label: string; when?: undefined };

/** Things about this workspace that decide what the editor offers. */
export type EditorContext = { celebrations: boolean };

export type Spec = {
  name: string;
  group: 0 | 1 | 2 | 3;
  /** What it does when you hover or click it in a message. */
  behavior?: string;
  fields: Field[];
  /** Text by default, which can be made to open the profile. */
  clickable?: boolean;
  /** Drawn, not written, so weight, color and brackets don't apply. */
  glyph?: boolean;
};

export const GROUPS = ['Names', 'Profile', 'Status and time', 'Extras'];
export const PROFILE = 'Hover for their profile card. Click to open their profile.';

const toggle = (key: Key, label: string): Field => ({ kind: 'toggle', key, label });

export const SPECS: Record<ItemType, Spec> = {
  display: {
    name: 'Display name',
    group: 0,
    behavior: PROFILE,
    fields: [toggle('nickname', 'Use my nickname for them')],
  },
  full: {
    name: 'Full name',
    group: 0,
    behavior: PROFILE,
    fields: [
      {
        kind: 'choice',
        key: 'part',
        label: 'Show',
        options: [
          ['full', 'Full'],
          ['first', 'First'],
          ['short', 'Short'],
        ],
      },
      toggle('hideSame', 'Hide if it matches the display name'),
    ],
  },
  username: { name: 'Username', group: 0, behavior: PROFILE, fields: [toggle('at', 'Include the @')] },
  id: { name: 'User ID', group: 0, behavior: 'Click to copy it.', fields: [] },
  pronouns: { name: 'Pronouns', group: 1, clickable: true, fields: [] },
  title: {
    name: 'Job title',
    group: 1,
    clickable: true,
    fields: [{ kind: 'range', key: 'max', label: 'Cut off at', ...CUT }],
  },
  localTime: {
    name: 'Local time',
    group: 1,
    clickable: true,
    fields: [
      {
        kind: 'choice',
        key: 'moment',
        label: 'Show',
        options: [
          ['sent', 'When sent'],
          ['now', 'Right now'],
        ],
      },
      {
        kind: 'choice',
        key: 'clock',
        label: 'Clock',
        options: [
          ['12', '12-hour'],
          ['24', '24-hour'],
        ],
      },
      toggle('hideSame', 'Hide if it matches my time'),
    ],
  },
  role: { name: 'Role', group: 1, clickable: true, fields: [toggle('guests', 'Guests only')] },
  status: {
    name: 'Status',
    group: 2,
    behavior: 'Hover for the full status and when it clears.',
    fields: [
      {
        kind: 'choice',
        key: 'status',
        label: 'Show',
        options: [
          ['emoji', 'Emoji'],
          ['text', 'Text'],
          ['both', 'Both'],
        ],
      },
      { kind: 'range', key: 'max', label: 'Cut off at', ...CUT, when: (options) => options.status !== 'emoji' },
    ],
  },
  presence: {
    name: 'Presence dot',
    group: 2,
    glyph: true,
    behavior: 'No hover card or click. Slack doesn’t have one for this.',
    fields: [toggle('active', 'Only show when active')],
  },
  badges: {
    name: 'Badges',
    group: 2,
    glyph: true,
    behavior: 'Slack’s own badges, moved out of the name.',
    fields: [
      toggle('vip', 'VIP'),
      toggle('app', 'App, workflow and agent tags'),
      toggle('via', '“Via app” tag'),
      {
        kind: 'toggle',
        key: 'celebration',
        label: 'New hire and work anniversary',
        when: (_options, { celebrations }) => celebrations,
      },
    ],
  },
  time: {
    name: 'Timestamp',
    group: 2,
    behavior: 'Hover for the full date and time. Click to jump to the message.',
    fields: [
      {
        kind: 'select',
        key: 'format',
        label: 'Format',
        options: [
          ['slack', 'Slack’s setting'],
          ['plain', 'Without AM or PM'],
          ['relative', '5 minutes ago'],
          ['dated', 'Add the date when it’s not today'],
          ['full', 'Today at 10:42 AM (no hover)'],
        ],
      },
    ],
  },
  separator: {
    name: 'Separator',
    group: 3,
    behavior: 'Only shows when there’s something on both sides, and never doubles up.',
    fields: [
      {
        kind: 'choice',
        key: 'char',
        label: 'Character',
        options: SEPARATORS.map((char) => [char, char]),
      },
    ],
  },
  template: {
    name: 'Template',
    group: 3,
    clickable: true,
    fields: [
      {
        kind: 'template',
        key: 'text',
        label: 'Text',
        tokens: ['display', 'full', 'first', 'username', 'pronouns', 'title', 'time'],
      },
    ],
  },
  button: {
    name: 'Button',
    group: 3,
    glyph: true,
    fields: [
      { kind: 'action', key: 'action', label: 'Action' },
      {
        kind: 'template',
        key: 'text',
        label: 'Text to copy',
        tokens: ['id', 'display', 'full', 'username', 'title'],
        when: ({ action }) => action === 'copy',
      },
      {
        kind: 'template',
        key: 'url',
        label: 'Address',
        tokens: ['id', 'username', 'display'],
        when: ({ action }) => action === 'link',
      },
    ],
  },
  push: {
    name: 'Push right',
    group: 3,
    behavior: 'Moves everything after it to the right edge. Slack’s message toolbar covers that edge while you hover.',
    fields: [],
  },
};

export const GALLERY_HINTS: Partial<Record<ItemType, string>> = {
  badges: 'VIP, APP, via app',
  separator: '·  |  —  /',
  template: '{first} ({pronouns})',
  button: 'Copy ID, open a link…',
  push: 'Fills the gap',
};

const SAMPLES: Partial<Record<ItemType, string>> = {
  display: 'Display name',
  full: 'Full Name',
  username: '@username',
  pronouns: 'they/them',
  title: 'Designer',
  template: 'Template',
};
const SAMPLE_STATUS = { emoji: 'palm_tree', text: 'On holiday until Monday' };

/** What an item looks like on your own message; `why` is set when that's a sample of something you'd not see there. */
export type Preview = { text: string; emoji?: string; why?: string };

export function previewOf(item: Item, facts: Facts, now: number): Preview {
  const { type, options } = item;
  const hidden = options.notMine
    ? 'You’ve hidden this on your own messages.'
    : options.onHover
      ? 'Appears when you hover the message.'
      : undefined;
  const text = textOf(item, facts, now);

  switch (type) {
    case 'separator':
      return { text: options.char };
    case 'push':
      return { text: '' };
    case 'time':
      return { text: timeSample(options.format, facts), why: hidden };
    case 'badges':
      return { text: '', why: 'You don’t have any badges right now. Showing samples.' };
    case 'presence':
    case 'button':
      return { text: '', why: hidden };
    case 'status': {
      const mine = facts.statusEmoji || facts.statusText;
      const status = mine ? { emoji: facts.statusEmoji, text: facts.statusText } : SAMPLE_STATUS;
      return {
        emoji: options.status === 'text' ? undefined : status.emoji,
        text: options.status === 'emoji' ? '' : cutStatus(status.text, options.max),
        why: mine ? hidden : 'You don’t have a status set. Showing a sample.',
      };
    }
    case 'localTime': {
      if (text) return { text, why: hidden };
      const sample = textOf({ type, options: { ...options, hideSame: false } }, facts, now);
      return {
        text: sample || (options.clock === '12' ? '11:42 PM for them' : '23:42 for them'),
        why: 'This matches your own clock, so it stays hidden on your messages. Showing a sample.',
      };
    }
    case 'role':
      return text
        ? { text, why: hidden }
        : {
            text: options.guests ? 'Guest' : 'Admin',
            why: 'Only shows for owners, admins and guests. Showing a sample.',
          };
    case 'full':
      if (!text && facts.fullName)
        return {
          text: textOf({ type, options: { ...options, hideSame: false } }, facts, now),
          why: 'Yours matches your display name, so it stays hidden on your messages.',
        };
  }
  return text ? { text, why: hidden } : { text: SAMPLES[type] ?? '', why: 'You haven’t set one. Showing a sample.' };
}

function timeSample(format: Options['format'], facts: Facts): string {
  if (format === 'relative') return '5 minutes ago';
  const time = tokenValue('time', facts) ?? '';
  if (format === 'plain') return time.replace(/\s[AP]M$/, '');
  return format === 'full' ? `Today at ${time}` : time;
}

/** The line under an item's name in the editor. */
export function describe(item: Item, why: string | undefined): string {
  const { type, options } = item;
  if (type === 'button') {
    if (options.action === 'copy') return 'Copies this text when clicked.';
    if (options.action === 'link') return 'Opens this address in the browser.';
    return 'Runs this from their right-click menu. Hidden for people who don’t have it.';
  }
  const { behavior } = SPECS[type];
  return (
    why ?? behavior ?? (options.click === 'profile' ? PROFILE : 'Plain text, unless you make it open their profile.')
  );
}
