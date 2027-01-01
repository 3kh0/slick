import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'BetterHuddles';
export const pluginName = 'Better Huddles';
export const description =
  'A lighter huddle client with its own window, optional in-page controls, and a direct Chime connection';
export const category: PluginCategory = 'sounds';
export const authors = '@evan-gan';
export const defaultEnabled = false;

const pin = (label: string, visible = false) => ({
  type: 'boolean' as const,
  hidden: true,
  label,
  default: visible,
});

export const toolbarButtons = {
  pinMic: pin('Microphone', true),
  pinCamera: pin('Camera', true),
  pinShare: pin('Screen sharing', true),
  pinCaptions: pin('Captions', true),
  pinReact: pin('Reactions', true),
  pinHand: pin('Raise hand', true),
  pinAudioOnly: pin('Audio only'),
  pinStickers: pin('Stickers'),
  pinTheme: pin('Choose a theme'),
  pinThread: pin('Open thread'),
  pinChannel: pin('Go to channel'),
  pinLink: pin('Copy link'),
  pinTopic: pin('Topic'),
  pinInvite: pin('Invite people'),
  pinSettings: pin('Huddle settings'),
};
export type ToolbarButton = keyof typeof toolbarButtons;
export const buttonKeys = Object.keys(toolbarButtons) as ToolbarButton[];

export function pinnedButtons(config: Partial<Record<ToolbarButton, boolean>>) {
  return buttonKeys.filter((key) => config[key] ?? toolbarButtons[key].default);
}

export const defaultCard: ToolbarButton[] = ['pinMic', 'pinCamera', 'pinShare'];
export function cardButtons(saved: string) {
  const choices = saved.split(',').filter((key): key is ToolbarButton => buttonKeys.includes(key as ToolbarButton));
  return [...new Set(choices)].slice(0, 3);
}
export function visibleButtons(config: Partial<Record<ToolbarButton | 'compactControls', boolean>>) {
  return config.compactControls === false
    ? buttonKeys.filter(
        (key) => !['pinThread', 'pinChannel', 'pinLink', 'pinTheme', 'pinAudioOnly', 'pinReact'].includes(key),
      )
    : pinnedButtons(config);
}
export function fitToolbar(pins: ToolbarButton[], width: number, small: boolean) {
  const [button, split, leave, gap] = small ? [32, 22, 40, 4] : [44, 30, 64, 10];
  let used = leave;
  for (let i = 0; i < pins.length; i++) {
    const key = pins[i];
    used += gap + button + (key === 'pinMic' || key === 'pinCamera' || key === 'pinShare' ? split : 0);
    const more = i + 1 === buttonKeys.length ? 0 : gap + button;
    if (used + more > width) return pins.slice(0, i);
  }
  return pins;
}

export const muteKeys = [
  { value: 'CommandOrControl+Shift+Space', label: '⌘ / Ctrl + Shift + Space' },
  { value: 'CommandOrControl+Shift+M', label: '⌘ / Ctrl + Shift + M' },
  { value: 'Alt+Shift+M', label: 'Option / Alt + Shift + M' },
] as const;

export const settings = {
  sidebarChat: pin('Chat', true),
  sidebarPeople: pin('People', true),
  sidebarCaptions: pin('Caption history', true),
  sidebarNotes: pin('Meeting notes'),
  groupPhotos: pin('Group up to four camera-off participants in one tile', true),
  showThemes: pin('Show shared huddle themes', true),
  showReactions: pin('Show reactions', true),
  animateReactions: pin('Animate reactions', true),
  showGifs: pin('Show GIFs from GIPHY', true),
  allowMute: pin('Allow other participants to mute me', true),
  showMuter: pin('Show who muted me'),
  autoRejoin: pin('Automatically rejoin at the 24-hour limit'),
  autoLeave: pin('Leave the huddle when my computer locks'),
  pipLayout: {
    type: 'select',
    hidden: true,
    label: 'Picture in picture layout',
    default: 'card',
    options: [
      { value: 'card', label: 'Card' },
      { value: 'bar', label: 'Bar' },
      { value: 'video', label: 'Video' },
    ],
  },
  pipHoverControls: pin('Show controls on hover', true),
  autoPip: pin('Show picture in picture when I switch away'),
  globalMute: pin('Mute and unmute while Slack is in the background'),
  muteSound: pin('Play a sound when I mute with the keyboard', true),
  unmuteSound: pin('Play a sound when I unmute with the keyboard', true),
  muteShortcut: {
    type: 'select',
    label: 'Mute or unmute',
    default: muteKeys[0].value,
    options: [...muteKeys],
    hidden: true,
  },
  cardButtons: { type: 'text', label: 'Card buttons', default: defaultCard.join(','), hidden: true },
  firstShare: pin('Focus one screen at a time when several people share'),
  gridShares: pin('Show everyone and shared screens in an equal grid'),
  speakingOutline: pin('Outline everyone who’s speaking', true),
  showTalking: pin('Show hidden speakers at the bottom left'),
  overlayCaptions: pin('Overlay captions on the huddle'),
  captionWidth: { type: 'number', label: 'Caption width', hidden: true, default: 485, min: 220 },
  captionSize: {
    type: 'select',
    label: 'Caption size',
    hidden: true,
    default: 'Medium',
    options: [
      { value: 'Small', label: 'Small' },
      { value: 'Medium', label: 'Medium' },
      { value: 'Large', label: 'Large' },
    ],
  },
  cameraOnJoin: pin('Turn on your camera'),
  captionsOnJoin: pin('Turn on captions'),
  mirrorPreview: pin('Mirror my preview', true),
  videoStats: pin('Log video statistics to the console'),
  shareAudio: pin('Include audio when sharing my screen'),
  linuxShareApp: { type: 'text', hidden: true, label: 'Linux audio source', default: '' },
  shareResolution: {
    type: 'select',
    hidden: true,
    label: 'Resolution',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Auto' },
      { value: '720', label: '720p' },
      { value: '1080', label: '1080p' },
    ],
  },
  shareFrameRate: {
    type: 'select',
    hidden: true,
    label: 'Frame rate',
    default: '30',
    options: [
      { value: '15', label: '15 fps' },
      { value: '30', label: '30 fps' },
    ],
  },
  showSharePen: pin('Show the pen in picture in picture', true),
  allowDrawing: pin('Allow drawing on my shared screen'),
  autoGain: pin('Automatic gain control', true),
  layout: {
    hidden: true,
    type: 'select',
    label: 'Open huddles as',
    description: "Where a huddle shows when you start or join it. Its header buttons move it while you're in it.",
    default: 'separate',
    options: [
      { value: 'page', label: 'In the Slack window' },
      { value: 'minimized', label: 'Minimized in the Slack window' },
      { value: 'separate', label: 'In a new window' },
      { value: 'pip', label: 'Picture in picture', aliases: ['window'] },
    ],
  },
  noiseSuppression: {
    hidden: true,
    type: 'select',
    label: 'Noise suppression',
    description:
      "Voice Focus is the noise suppression Slack's own huddles use. Where it can't run, the browser's is used instead.",
    default: 'voiceFocus',
    options: [
      { value: 'voiceFocus', label: 'Voice Focus' },
      { value: 'browser', label: 'Browser' },
      { value: 'off', label: 'Off' },
    ],
  },
  alwaysOnTop: pin('Keep the huddle window on top'),
  skipPreview: {
    hidden: true,
    type: 'boolean',
    label: 'Skip huddle preview',
    description:
      'Join a huddle as soon as you click without the preview. Right-click a Huddle or Join button to see the preview anyway. Incoming calls will still show it.',
    default: false,
  },
  participantSide: {
    hidden: true,
    type: 'select',
    label: 'Participant strip',
    default: 'right',
    options: [
      { value: 'right', label: 'Right' },
      { value: 'left', label: 'Left' },
      { value: 'bottom', label: 'Bottom' },
      { value: 'hidden', label: 'Hide' },
    ],
  },
  hideNonVideo: {
    hidden: true,
    type: 'boolean',
    label: 'Hide non-video participants',
    description: 'Hide participants with their cameras off, unless they raise their hand. Screen shares stay visible.',
    default: false,
  },
  showInvitedTiles: {
    hidden: true,
    type: 'boolean',
    label: 'Show invited people as tiles',
    description: "People invited to the huddle who haven't joined yet appear on the stage, faded, until they join.",
    default: true,
  },
  highlightActiveSpeaker: {
    hidden: true,
    type: 'boolean',
    label: 'Highlight the active speaker',
    description: "Adds a glow around whoever's been talking most. Everyone who's talking still gets a ring.",
    default: true,
  },
  compactControls: {
    hidden: true,
    type: 'boolean',
    label: 'Compact huddle controls',
    description: 'Group secondary controls under More options.',
    default: true,
  },
  ...toolbarButtons,
  autoHideControls: {
    hidden: true,
    type: 'boolean',
    label: 'Auto-hide huddle controls',
    description: 'Hide controls after three seconds of inactivity. Move the pointer or press a key to show them.',
    default: false,
  },
  compactNoVideo: {
    hidden: true,
    type: 'boolean',
    label: 'Compact participant strip',
    description:
      'Use a narrower participant strip during screen sharing. Photos stay square and cameras keep their video shape.',
    default: true,
  },
} as const satisfies SettingsSchema;

export type HuddleSettings = {
  [K in keyof typeof settings]: (typeof settings)[K] extends { type: 'boolean' }
    ? boolean
    : (typeof settings)[K] extends { type: 'number' }
      ? number
      : (typeof settings)[K] extends { options: readonly { value: infer T }[] }
        ? T
        : string;
};
