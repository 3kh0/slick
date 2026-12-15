import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'LetMeIn';
export const pluginName = 'Let Me In';
export const description = 'Detects an expired Slack session and offers to sign back in with a passkey';
export const category: PluginCategory = 'app';
export const defaultEnabled = false;

export const settings = {
  autoSignIn: {
    type: 'boolean',
    label: 'Sign back in without asking',
    default: false,
  },
} as const satisfies SettingsSchema;
