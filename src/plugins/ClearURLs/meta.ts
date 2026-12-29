import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'ClearURLs';
export const pluginName = 'Clear URLs';
export const description = 'Automatically removes tracking elements from URLs you send';
export const category: PluginCategory = 'privacy';
export const authors = ['rowan', 'jeremy', 'izie'] as const;
export const defaultEnabled = false;

export const settings = {
  extraRules: {
    type: 'text',
    label: 'Extra rules',
    description: 'Comma-separated additional rules: "param" or "param@host" ("*" wildcards allowed)',
    default: '',
  },
} as const satisfies SettingsSchema;
