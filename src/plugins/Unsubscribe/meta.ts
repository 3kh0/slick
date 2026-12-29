import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'Unsubscribe';
export const pluginName = 'Unsubscribe';
export const description = 'Add an Unsubscribe button to the composer that turns off notifications for thread replies.';
export const category: PluginCategory = 'composer';
export const authors = ['Tom (Deployor)', 'rowan'] as const;
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
