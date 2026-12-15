import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'HuddlePersist';
export const pluginName = 'Huddle Persist';
export const description = 'Keeps you in a huddle after you are removed from its channel.';
export const category: PluginCategory = 'sounds';
export const defaultEnabled = false;

export const settings = {
  reopenWindow: {
    type: 'boolean',
    label: 'Reopen the huddle window',
    description: 'Reopen the huddle window after the channel is removed, since Slack closes it.',
    default: true,
  },
  logActivity: {
    type: 'boolean',
    label: 'Log activity',
    description: 'Print what this plugin blocks to the console.',
    default: false,
  },
} as const satisfies SettingsSchema;
