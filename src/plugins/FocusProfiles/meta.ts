import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'FocusProfiles';
export const pluginName = 'Focus Profiles';
export const description =
  'Switch between profiles that limit Slack to the channels and people you choose, and quiet the rest.';
export const category: PluginCategory = 'app';
export const authors = ['Ingo Wolf', 'rowan'] as const;
export const defaultEnabled = false;

export const settings = {
  showOnStartup: {
    type: 'boolean',
    label: 'Show profiles on startup',
    description: 'Choose a focus profile or continue without one when Slack opens.',
    default: false,
  },
  shortcut: {
    type: 'boolean',
    label: 'Keyboard shortcut',
    description: 'Ctrl+Alt+F (⌘⌥F on a Mac) opens the profile switcher',
    default: true,
  },
  replaceFocusMode: {
    type: 'boolean',
    label: 'Replace Slack’s focus mode',
    description:
      'Slack’s focus button opens your profiles instead. Focus mode turned on from another device is ignored here.',
    default: true,
  },
  showButton: {
    type: 'boolean',
    label: 'Also show the switcher in the top bar',
    default: false,
  },
} as const satisfies SettingsSchema;
