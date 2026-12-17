import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'LocaleLock';
export const pluginName = 'Locale Lock';
export const description =
  'Dates, times and numbers follow the language you picked in Slack, instead of the language of the computer you are on.';
export const category: PluginCategory = 'app';
export const defaultEnabled = false;

export const settings = {
  numbers: {
    type: 'boolean',
    label: 'Numbers too',
    description: 'Group digits the way your Slack language does, so member counts read 1.234 instead of 1,234.',
    default: true,
  },
  navigatorLanguage: {
    type: 'boolean',
    label: 'Browser language',
    description: 'Answer navigator.language with your Slack language, so scripts that ask follow it too.',
    default: true,
  },
} as const satisfies SettingsSchema;
