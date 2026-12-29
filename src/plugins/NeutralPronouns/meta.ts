import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'NeutralPronouns';
export const pluginName = 'Neutral Pronouns';
export const description = 'Rewrites he/she pronouns in messages you send to they/them, adjusting nearby verbs.';
export const category: PluginCategory = 'composer';
export const authors = ['JosTheDude', 'rowan', 'izie'] as const;
export const defaultEnabled = false;
export const settings = {
  escape: {
    type: 'text',
    label: 'Escape character',
    description: 'Put this right before a pronoun to send it unchanged, like \\she. Leave empty to turn escaping off.',
    default: '\\',
    maxLength: 8,
  },
} as const satisfies SettingsSchema;
