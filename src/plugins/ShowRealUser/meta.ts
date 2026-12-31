import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'ShowRealUser';
export const pluginName = 'Show Real User';
export const description = 'Show who actually sent a message when a relay bot posts on their behalf';
export const category: PluginCategory = 'messages';
export const authors = '@deployor, @3kh0';
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
