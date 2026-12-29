import type { PluginCategory, SettingsSchema } from '$slick';
import { defaultRule } from './rules.ts';

export const id = 'ReplyActions';
export const pluginName = 'Reply Actions';
export const description = 'Run actions after Slack sends a message, automatically or with a custom shortcut.';
export const category: PluginCategory = 'composer';
export const authors = ['Ingo Wolf'] as const;
export const defaultEnabled = false;
export const settings = {
  rules: { type: 'text', label: 'Reply rules', hidden: true, maxLength: 64000, default: JSON.stringify([defaultRule]) },
} as const satisfies SettingsSchema;
