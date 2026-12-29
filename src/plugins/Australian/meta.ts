import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'Australian';
export const pluginName = 'Australian';
export const description =
  'Adds an Australia button to the message box that sends your messages and images upside down, with Australian versions of emoji.';
export const category: PluginCategory = 'composer';
export const authors = ['Ingo Wolf', 'rowan'] as const;
export const defaultEnabled = false;

export const settings = {
  active: {
    type: 'boolean',
    label: 'Send messages upside down',
    description: 'Also toggled by the Australia button in the message box',
    default: false,
  },
  flipImages: {
    type: 'boolean',
    label: 'Upload images upside down',
    description: 'While you send upside down, PNG, JPEG and WebP images are turned upside down before they upload',
    default: true,
  },
} as const satisfies SettingsSchema;
