import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'IgnoreTime';
export const pluginName = 'Ignore Time';
export const description = 'Makes Slack not copy that stupid little timestamp';
export const category: PluginCategory = 'messages';
export const authors = ['izie', 'rowan'] as const;
export const defaultEnabled = true;

export const settings = {} as const satisfies SettingsSchema;
