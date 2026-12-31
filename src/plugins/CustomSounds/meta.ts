import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'CustomSounds';
export const pluginName = 'Custom Sounds';
export const description = 'Override Slack notification sounds with your own audio file.';
export const category: PluginCategory = 'sounds';
export const authors = '@3kh0';
export const defaultEnabled = false;

export const settings = {
  soundPath: {
    type: 'file',
    label: 'Sound file',
    description: 'Local audio file to play for notifications',
    default: '',
    accept: 'audio/*,.aac,.aif,.aiff,.caf,.flac,.m4a,.mp3,.oga,.ogg,.opus,.wav,.webm',
  },
} as const satisfies SettingsSchema;
