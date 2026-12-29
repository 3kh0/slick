import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'UserPronouns';
export const pluginName = 'User Pronouns';
export const description = "Display users' pronouns next to their messages";
export const category: PluginCategory = 'people';
export const authors = ['rowan'] as const;
export const defaultEnabled = false;

export const settings = {
  showOwn: {
    type: 'boolean',
    label: 'Show your own pronouns',
    default: true,
  },
} as const satisfies SettingsSchema;
