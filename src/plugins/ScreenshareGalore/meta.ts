import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'ScreenshareGalore';
export const pluginName = 'Screenshare Galore';
export const description = 'Lets you share your screen in a huddle even when two people already are';
export const category: PluginCategory = 'people';
export const defaultEnabled = false;
export const settings = {} as const satisfies SettingsSchema;
