import type { SettingsSchema } from '$slick';
import type { PluginCategory } from '../../shared/settings.ts';

export const id = 'RichBlocks';
export const pluginName = 'Rich Blocks';
export const description = 'Add rich blocks of content to your messages!';
export const category: PluginCategory = 'composer';
export const requiredAPIs = ["onMessageSendBlocks", "redux"];
export const defaultEnabled = false;

const OPTS = [
  { value: 'full', label: 'Enabled with button' },
  { value: 'juston', label: 'Enabled without button' },
  { value: 'disabled', label: 'Disabled' },
]

export const settings = {
  fence: {
    type: "text",
    label: "Fence",
    description: "The text that opens and closes a block",
    default: ";;;",
    maxLength: 16,
  },
  mpl: {
    type: 'number',
    label: 'Maximum popup length',
    description: "The maximum number of items that can be present in the popup at a time",
    default: 7,
    min: 3,
    max: 20,
  },
  forceJsonUnparse: {
    type: 'boolean',
    label: 'Force JSON unparser (for pros only)',
    description: 'Instead of unparsing blocks into your fence notation where possible (which does drop some settings if you sent custom blocks), force it to always unparse to the raw json.',
    default: false,
  },
  /*context: {
    type: 'select',
    label: 'Context',
    description: 'Usability of context blocks (small grey text)',
    default: 'full',
    options: OPTS,
  },
  context: {
    type: 'select',
    label: 'Context',
    description: 'Usability of collapsible sections',
    default: 'full',
    options: OPTS,
  },
  context: {
    type: 'select',
    label: 'Context',
    description: 'Usability of client-specific blocks',
    default: 'full',
    options: OPTS,
  },
  context: {
    type: 'select',
    label: 'Context',
    description: 'Usability of card blocks',
    default: 'full',
    options: OPTS,
  },*/
} as const satisfies SettingsSchema;
