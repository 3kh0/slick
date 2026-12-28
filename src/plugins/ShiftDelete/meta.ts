import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'ShiftDelete';
export const pluginName = 'Shift Delete';
export const description =
  'Hold a key while clicking Delete, or use the trash button in the message toolbar, to skip Slack’s confirmation dialog.';
export const category: PluginCategory = 'messages';
export const defaultEnabled = false;

export const settings = {
  key: {
    type: 'text',
    label: 'Hold key',
    description: 'Hold this key to reveal the quick delete button and skip Slack’s delete confirmation.',
    default: 'shift',
    hidden: true,
    maxLength: 64,
  },
} as const satisfies SettingsSchema;
