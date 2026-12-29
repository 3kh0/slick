import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'BetterMentions';
export const pluginName = 'Better Mentions';
export const description = 'See who’s out of office or missing from the channel when you mention people or groups.';
export const category: PluginCategory = 'people';
export const authors = ['Ingo Wolf', 'rowan'] as const;
export const defaultEnabled = false;
export const settings = {
  expandMissing: { type: 'boolean', label: 'Auto-expand Not in channel', default: false },
  expandAway: { type: 'boolean', label: 'Auto-expand Out of office', default: false },
} as const satisfies SettingsSchema;
