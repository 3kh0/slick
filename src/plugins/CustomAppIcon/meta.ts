import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';
import { ICONS } from './icons.ts';

export const id = 'CustomAppIcon';
export const pluginName = 'Custom App Icon';
export const description = 'Swap the Slick dock, taskbar or browser tab icon for a built-in design or your own image.';
export const category: PluginCategory = 'appearance';
export const authors = 'JosTheDude';
export const defaultEnabled = false;

export const settings = {
  icon: {
    type: 'select',
    label: 'Icon',
    default: 'slick',
    options: [...ICONS.map((icon) => ({ value: icon.id, label: icon.label })), { value: 'custom', label: 'Custom' }],
    hidden: true,
  },
  autoInvert: {
    type: 'boolean',
    label: 'Auto-switch inverted icons',
    description: 'Use the normal icon in light mode and its inverted design in dark mode.',
    default: false,
  },
  appearance: {
    type: 'select',
    label: 'Appearance',
    description: 'System follows your icon style on macOS, and light or dark mode everywhere else.',
    default: 'system',
    when: { setting: 'autoInvert', is: false },
    options: [
      { value: 'system', label: 'System' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ],
  },
} as const satisfies SettingsSchema;
