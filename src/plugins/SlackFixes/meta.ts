import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'SlackFixes';
export const pluginName = 'Slack Fixes';
export const description = "Fixes small bugs in Slack's UI.";
export const category: PluginCategory = 'app';
export const authors = '@IzieStratt';
export const defaultEnabled = false;

export const settings = {
  hoverQuotes: {
    type: 'boolean',
    label: 'Quotes in message link previews',
    description: 'Keep quoted lines as quotes when you hover a message link.',
    default: true,
  },
} as const satisfies SettingsSchema;
