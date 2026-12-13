import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'FocusProfiles';
export const pluginName = 'Focus Profiles';
export const description =
  'Switch between profiles that limit Slack to the channels and people you choose, and quiet the rest.';
export const category: PluginCategory = 'app';
export const defaultEnabled = false;

export const settings = {
  shortcut: {
    type: 'boolean',
    label: 'Keyboard shortcut',
    description: 'Ctrl+Alt+F (⌘⌥F on a Mac) opens the profile switcher',
    default: true,
  },
  showButton: {
    type: 'boolean',
    label: 'Show the switcher in the top bar',
    default: true,
  },
} as const satisfies SettingsSchema;
