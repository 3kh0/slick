import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';
import { ICONS } from './icons.ts';

export const id = 'CustomAppIcon';
export const pluginName = 'Custom App Icon';
export const description = 'Swap the Slick dock, taskbar or browser tab icon for a built-in design or your own image.';
export const category: PluginCategory = 'appearance';
export const authors = '@JosTheDude';
export const defaultEnabled = false;

export const settings = {
  icon: {
    type: 'select',
    label: 'Icon',
    default: 'slick',
    options: [...ICONS.map((icon) => ({ value: icon.id, label: icon.label })), { value: 'custom', label: 'Custom' }],
    hidden: true,
  },
  appearance: {
    type: 'select',
    label: 'Appearance',
    description: 'System follows your icon style on macOS, and light or dark mode everywhere else.',
    default: 'system',
    options: [
      { value: 'system', label: 'System' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ],
  },
  keepAfterQuit: {
    type: 'boolean',
    label: 'Keep icon after quitting (macOS)',
    description:
      'Saves the icon onto Slick.app itself. This adds a file inside the signed app, so strict code signature checks fail until you turn it off.',
    default: false,
  },
} as const satisfies SettingsSchema;
