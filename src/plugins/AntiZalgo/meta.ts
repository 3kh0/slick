import type { PluginCategory } from '../../shared/settings.ts';

export const id = 'AntiZalgo';
export const pluginName = 'AntiZalgo';
export const description = 'Keep zalgo text in messages and profiles from covering the screen.';
export const category: PluginCategory = 'people';
export const authors = ['izie', 'rowan'] as const;
export const defaultEnabled = false;
