import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'NotificationRules';
export const pluginName = 'Notification Rules';
export const description =
  'Choose which message notifications to hide, redact or silence based on who sent them, where and what they say.';
export const category: PluginCategory = 'sounds';
export const authors = ['Ingo Wolf', 'rowan'] as const;
export const defaultEnabled = false;

export const settings = {
  rules: { type: 'text', label: 'Rules', hidden: true, default: '[]', maxLength: 65536 },
} as const satisfies SettingsSchema;
