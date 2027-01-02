import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'OwlMode';
export const pluginName = 'Owl Mode';
export const description = 'Reply and react anonymously as the author of your owl confessions';
export const category: PluginCategory = 'hackclub';
export const authors = 'jeremy (Taut), ported by izie';
export const defaultEnabled = false;

export const settings = {
  autoSave: {
    type: 'boolean',
    label: 'Save reply keys automatically',
    description: 'Save confession keys whenever owl shows them, without asking',
    default: false,
  },
} as const satisfies SettingsSchema;
