import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'OrganizedBirthday';
export const pluginName = 'Organized Birthday';
export const description =
  "Moves channels mentioned in a bot's DMs into a sidebar section and lists their links (Figma first)";
export const category: PluginCategory = 'channels';
export const defaultEnabled = false;

export const settings = {
  section: {
    type: 'text',
    label: 'Channel section ID',
    description: 'Filled in by picking a section in the panel below. Leave empty to pick one.',
    default: '',
    maxLength: 100,
  },
  botUserId: {
    type: 'text',
    label: 'Bot user ID',
    description: 'The bot user (Bday-pheus) whose DMs are scanned',
    default: 'U0BQ6T1CFLG',
    maxLength: 30,
  },
  channelMessages: {
    type: 'number',
    label: 'Recent messages to check',
    description:
      'How many recent messages to check in each mentioned channel (topic, description and pins are always checked)',
    default: 5,
    min: 1,
    max: 200,
  },
} as const satisfies SettingsSchema;
