import type { SettingsSchema } from '$slick';
import type { PluginCategory } from '../../shared/settings.ts';
import { OPTS } from './parse.ts'

export const id = 'RichBlocks';
export const pluginName = 'Rich Blocks';
export const description = 'Add rich blocks of content to your messages!';
export const category: PluginCategory = 'composer';
export const requiredAPIs = ["onMessageSendBlocks", "redux"];
export const defaultEnabled = false;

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

  showPopup: {
    type: 'boolean',
    label: 'Show popup',
    description: 'If false, will completely disable the popup.',
    default: true,
  },
  ...Object.fromEntries(
    Object.entries(OPTS).map(([k, o]) => ["opt_"+k, {
      type: 'boolean',
      label: `Show ${o.nam} Blocks`,
      description: `Whether to show ${o.nam} blocks in the popup or not`,
      ...(o.power? { when: { setting: 'advanced', is: true } } : {}),
      default: !o.power

      /*type: 'select',
      label: o.nam+" Blocks",
      description: "Usability of "+o.desc,
      ...(o.power? { when: { setting: 'advanced', is: true } } : {}),
      default: o.power? 'nopop' : 'full',
      options: [
        { value: 'full', label: 'Fully enabled' },
        { value: 'nopop', label: 'Hidden from popup' },
        { value: 'disabled', label: 'Disabled' },
      ],*/
    }])
  ),

  advanced: {
    type: 'boolean',
    label: 'Advanced settings & power blocks',
    description: "Show the advanced settings & power blocks. Make sure you know what you're doing! With great power comes great responsibility.",
    default: false,
  },
  forceJsonUnparse: {
    type: 'boolean',
    when: { setting: 'advanced', is: true },
    label: 'Force JSON unparser',
    description: 'Instead of unparsing blocks into fence notation where possible (which does drop some settings if you sent custom blocks), force it to always unparse to the raw json.',
    default: false,
  },
} as const satisfies SettingsSchema;
