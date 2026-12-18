import type { SettingsSchema } from '$slick';
import type { PluginCategory } from '../../shared/settings.ts';

export const id = 'RichBlocks';
export const pluginName = 'Rich Blocks';
export const description = 'Context blocks, collapsable sections, tables, and more!';
export const category: PluginCategory = 'composer';
export const requiredAPIs = ["onMessageSendBlocks"];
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
  /*context: {
    type: 'select',
    label: 'Context',
    description: 'Usability of context blocks (small grey text)',
    default: 'full',
    options: OPTS,
  },*/
} as const satisfies SettingsSchema;
