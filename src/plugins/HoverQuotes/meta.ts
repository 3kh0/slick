import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'HoverQuotes';
export const pluginName = 'Hover Quotes';
export const description = 'Keeps quoted lines as quotes in the preview you get by hovering a message link.';
export const category: PluginCategory = 'messages';
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
