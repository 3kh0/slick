import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'MessageHeaders';
export const pluginName = 'Message Headers';
export const description =
  'Choose what goes in the line above each message: names, pronouns, status, time, buttons and more, in any order and size.';
export const category: PluginCategory = 'messages';
export const authors = '@ingoau';
export const defaultEnabled = false;

export const settings = {
  layout: { type: 'text', label: 'Layout', default: '', maxLength: 20_000, hidden: true },
} as const satisfies SettingsSchema;
