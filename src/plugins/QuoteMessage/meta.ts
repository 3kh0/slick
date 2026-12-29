import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'QuoteMessage';
export const pluginName = 'Quote Message';
export const description =
  'Adds a button to the message toolbar that quotes the message in your reply, formatting and line breaks included.';
export const category: PluginCategory = 'composer';
export const authors = ['Maaren', 'rowan'] as const;
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
