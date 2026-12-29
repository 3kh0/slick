import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'HoldForActions';
export const pluginName = 'Hold For Actions';
export const description =
  'Keeps the message hover toolbar out of the way until you hold a key, with per-button control over what shows.';
export const category: PluginCategory = 'messages';
export const authors = ['Ingo Wolf', 'rowan'] as const;
export const defaultEnabled = false;

export const settings = {
  key: {
    type: 'select',
    label: 'Hold key',
    description: 'Hold this while hovering a message to show its toolbar buttons.',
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
    description: 'Only wait for the key in threads. Elsewhere, buttons set to While holding show as usual.',
    default: false,
  },
} as const satisfies SettingsSchema;
