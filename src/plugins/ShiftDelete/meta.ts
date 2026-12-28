import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'ShiftDelete';
export const pluginName = 'Shift Delete';
export const description =
  'Hold a key while clicking Delete, or use the trash button in the message toolbar, to skip Slack’s confirmation dialog.';
export const category: PluginCategory = 'messages';
export const defaultEnabled = false;

export const settings = {
  key: {
    type: 'select',
    label: 'Modifier key',
    description: 'Hold this key to reveal the quick delete button and skip the delete confirmation.',
    default: 'shift',
    options: [
      { value: 'shift', label: 'Shift' },
      { value: 'alt', label: 'Alt / Option' },
      { value: 'control', label: 'Ctrl' },
      { value: 'meta', label: 'Cmd / Meta' },
    ],
  },
} as const satisfies SettingsSchema;
