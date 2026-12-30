import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'PauseScreenShare';
export const pluginName = 'Pause Screen Share';
export const description = 'Freeze your screen share and mute its audio from the floating huddle bar';
export const category: PluginCategory = 'sounds';
export const defaultEnabled = false;

export const settings = {
  icon: {
    type: 'select',
    label: 'Badge icon',
    description: 'Shown in the top right of your shared screen while it is paused',
    default: 'pause-filled',
    options: [
      { value: 'pause-filled', label: 'Pause (filled)' },
      { value: 'pause', label: 'Pause (outline)' },
      { value: 'eye-closed', label: 'Closed eye' },
      { value: 'moon-filled', label: 'Moon' },
      { value: 'clock-filled', label: 'Clock' },
      { value: 'stop-filled', label: 'Stop' },
    ],
  },
} as const satisfies SettingsSchema;
