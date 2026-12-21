import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'UIFixes';
export const pluginName = 'UI Fixes';
export const description = "General fixes for Slack's UI.";
export const category: PluginCategory = 'appearance';
export const defaultEnabled = false;

export const settings = {
  fullHeightThreadPane: {
    type: 'boolean',
    label: 'Fix thread pane layout',
    description:
      "Slack's newer layout stretches the channel header across the thread pane and cuts the thread off below it. Turn this on to fix it: the header stays over the channel only, and the thread pane gets the full window height like before, in pop-out windows too.",
    default: true,
  },
} as const satisfies SettingsSchema;
