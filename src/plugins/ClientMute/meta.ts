import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'ClientMute';
export const pluginName = 'Client Mute';
export const description = "Mute someone's huddle screen share on your side only, nobody else is affected";
export const category: PluginCategory = 'people';
export const defaultEnabled = true;

export const settings = {
  rememberAcrossHuddles: {
    type: 'boolean',
    label: 'Remember across huddles',
    description: 'Keep muted people muted the next time they join a huddle',
    default: false,
  },
  removeVoice: {
    type: 'boolean',
    label: 'Remove voice with the local helper',
    description:
      "Remove the muted person's voice using the local helper on this Mac. Everything you hear in the huddle is about 3 seconds late while it runs",
    default: false,
  },
} as const satisfies SettingsSchema;
