import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'ShiftDelete';
export const pluginName = 'Shift Delete';
export const description = 'Hold Shift while clicking Delete to remove a message without Slack’s confirmation dialog.';
export const category: PluginCategory = 'messages';
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
