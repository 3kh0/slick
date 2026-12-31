import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'HuddleMuteDetector';
export const pluginName = 'Huddle Mute Detector';
export const description = 'Show who muted you in a huddle';
export const category: PluginCategory = 'sounds';
export const authors = '@3kh0, @IzieStratt';
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
