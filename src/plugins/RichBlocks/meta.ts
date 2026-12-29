import type { SettingsSchema } from '$slick';
import type { PluginCategory } from '../../shared/settings.ts';

export const id = 'RichBlocks';
export const pluginName = 'Rich Blocks';
export const description = 'Add rich blocks of content to your messages!';
export const category: PluginCategory = 'composer';
export const requiredAPIs = ['onMessageSendBlocks', 'redux'] as const;
export const authors = ['Tsunami014', 'rowan', 'izie'] as const;
export const defaultEnabled = false;

// Other settings page defined in options.tsx
export const settings = {
  fence: {
    type: 'text',
    label: 'Fence',
    description: 'The text that opens and closes a block',
    default: ';;;',
    maxLength: 16,
  },
  mpl: {
    type: 'number',
    label: 'Maximum popup length',
    description: 'The maximum number of items that can be present in the popup at a time',
    default: 7,
    min: 3,
    max: 20,
  },
  showPopup: {
    type: 'boolean',
    label: 'Show popup',
    description: 'Show the popup when the text cursor is at the end of a fence',
    default: true,
  },
  toolbar: {
    type: 'boolean',
    label: 'Show the toolbar button',
    default: true,
  },

  advanced: {
    type: 'boolean',
    label: 'Advanced settings & power blocks',
    description:
      "Show the advanced settings & power blocks. Make sure you know what you're doing! With great power comes great responsibility.",
    default: false,
  },
  forceJsonUnparse: {
    type: 'boolean',
    when: { setting: 'advanced', is: true },
    label: 'Force JSON unparser',
    description:
      'Instead of unparsing blocks into fence notation where possible (which does drop some settings if you sent custom blocks), force it to always unparse to the raw json.',
    default: false,
  },
} as const satisfies SettingsSchema;
