import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'RestrictedChannelWarning';
export const pluginName = 'Restricted Channel Warning';
export const description = 'Warn admins before posting or sending a thread reply to an admins-only channel';
export const category: PluginCategory = 'composer';
export const authors = ['rowan', 'jeremy', 'izie'] as const;
export const defaultEnabled = false;
export const settings = {
  rememberPostAnyway: {
    type: 'boolean',
    label: 'Remember Post anyway',
    description:
      'Keep Post anyway choices across restarts for the same account and channel rules. Broadcasts still ask first.',
    default: false,
  },
} as const satisfies SettingsSchema;
