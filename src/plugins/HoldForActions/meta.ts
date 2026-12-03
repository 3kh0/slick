import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'HoldForActions';
export const pluginName = 'Hold For Actions';
export const description =
  'Only shows the message hover action toolbar while a configured key is held, keeping it visible when the overflow menu is open.';
export const category: PluginCategory = 'messages';
export const defaultEnabled = false;

export const settings = {
  key: {
    type: 'select',
    label: 'Hold key',
    description: 'Key to hold while hovering a message to reveal its action toolbar.',
    default: 'shift',
    options: [
      { value: 'shift', label: 'Shift' },
      { value: 'alt', label: 'Alt / Option' },
      { value: 'control', label: 'Ctrl' },
      { value: 'meta', label: 'Cmd / Meta' },
    ],
  },
  threadsOnly: {
    type: 'boolean',
    label: 'Only in threads',
    description: 'Only hide the hover toolbar in threads, leaving channels and DMs unchanged.',
    default: false,
  },
} as const satisfies SettingsSchema;
