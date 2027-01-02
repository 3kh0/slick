import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'ChannelMultiSelect';
export const pluginName = 'Channel Multi Select';
export const description =
  'Click the checkbox beside a channel or Shift-click a range or section to move channels, change notifications, mark them read, or leave.';
export const category: PluginCategory = 'channels';
export const authors = '@ingoau';
export const defaultEnabled = false;

export const settings = {
  alwaysShowCheckboxes: {
    type: 'boolean',
    label: 'Always show checkboxes',
    default: false,
  },
} as const satisfies SettingsSchema;
