import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'QuoteMessage';
export const pluginName = 'Quote Message';
export const description =
  'Adds buttons to the message toolbar that quote the message in your reply, formatting and line breaks included, or add a link to it.';
export const category: PluginCategory = 'composer';
export const authors = '@SSoggyTacoMan, @IzieStratt';
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
