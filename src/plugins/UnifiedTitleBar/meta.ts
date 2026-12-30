import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'UnifiedTitleBar';
export const pluginName = 'Unified Title Bar';
export const description = 'Linux only. Merge the title bar and menu bar into Slack’s top bar. Restart Slick to apply.';
export const category: PluginCategory = 'appearance';
export const defaultEnabled = false;

export const settings = {} as const satisfies SettingsSchema;
