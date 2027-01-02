import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'UnifiedTitleBar';
export const pluginName = 'Unified Title Bar';
export const description =
  'Linux only, on by default there. Merge the title bar and menu bar into Slack’s top bar. Restart Slick to apply.';
export const category: PluginCategory = 'appearance';
export const defaultEnabled = typeof navigator !== 'undefined' && /linux/i.test(navigator.platform);

export const settings = {} as const satisfies SettingsSchema;
