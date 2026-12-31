import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'MessageLogger';
export const pluginName = 'Message Logger';
export const description = 'Keep deleted and edited messages visible';
export const category: PluginCategory = 'messages';
export const authors =
  '@sadeshmukh, @ImShyMike, @IzieStratt, @0xDracula, @altvxs, @Devansh-awat, @purestellenium, @EwoudVV';
export const defaultEnabled = false;

export const settings = {
  saveImages: {
    type: 'boolean',
    label: 'Save image previews',
    description:
      'Cache accessible images while messages are visible and keep previews after deletion. Up to 3 previews per message and 128 deleted messages; large images are resized.',
    default: true,
  },
  hideWhileStreaming: {
    type: 'boolean',
    label: 'Hide in streamer mode',
    description:
      'While Streamer Mode is on, hide logged deletes and edits so Message Logger looks off. Logging continues.',
    default: false,
  },
  retentionDays: {
    type: 'number',
    label: 'Keep history for (days)',
    description: 'Discard logged deletes and edits older than this. 0 keeps them until the entry limit evicts them.',
    default: 30,
    min: 0,
    max: 3650,
  },
  deletedStyle: {
    type: 'select',
    label: 'Deleted style',
    description: 'How deleted messages should look',
    default: 'red',
    options: [
      { value: 'red', label: 'Red font' },
      { value: 'opacity', label: '50% opacity' },
    ],
  },
  editDisplay: {
    type: 'select',
    label: 'Edit display',
    description: 'How previous edits should look',
    default: 'diff',
    options: [
      { value: 'diff', label: 'Green and red diff' },
      { value: 'original', label: 'Strikethrough original' },
    ],
  },
  collapseEdits: {
    type: 'boolean',
    label: 'Collapse edit history',
    description: 'Show one change from the original for messages edited more than once. Click it to see every edit.',
    default: true,
  },
  ignoreSelf: {
    type: 'boolean',
    label: 'Ignore self',
    description: 'Skip edits and deletes for messages sent by you',
    default: false,
  },
  ignoreEditsFrom: {
    type: 'text',
    label: 'Ignore messages from',
    description:
      'Skip edits and deletes from these people and apps. Also takes comma-separated app, user, or bot IDs (e.g. A08GT3TM7A4)',
    default: '',
    pick: 'senders',
  },
  ignoreChannels: {
    type: 'text',
    label: 'Ignore channels',
    description: 'Skip edits and deletes in these channels. Also takes comma-separated channel IDs (e.g. C0266FRGV)',
    default: '',
    pick: 'channels',
  },
  allowBotEditsFrom: {
    type: 'text',
    label: 'Show bot edits from',
    description:
      'Log edits from these comma-separated bot or app IDs (e.g. A08GT3TM7A4). Bot edits are hidden by default.',
    default: '',
  },
  ignoreAnchors: {
    type: 'select',
    label: 'Ignore anchors',
    description: 'Skip deletions of bot-sent (anchored) messages',
    default: 'strict',
    options: [
      { value: 'off', label: 'Off' },
      {
        value: 'lax',
        label: "Don't log any deletions of a message sent by a bot, including on behalf of a user",
      },
      {
        value: 'strict',
        label: "Don't log any deletions of pinned messages sent by a bot, including on behalf of a user",
      },
    ],
  },
} as const satisfies SettingsSchema;
