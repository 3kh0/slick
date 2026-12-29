import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'SwipeActions';
export const pluginName = 'Swipe Actions';
export const description =
  'Swipe messages and Activity items sideways with two fingers on a trackpad to run a menu or hover action.';
export const category: PluginCategory = 'messages';
export const authors = ['Ingo Wolf', 'rowan'] as const;
export const defaultEnabled = false;

const action = (label: string, value: string) =>
  ({ type: 'text', label, default: value, maxLength: 200, hidden: true }) as const;

export const settings = {
  channelRight: action('Channels: swipe right', 'msg:comment'),
  channelLeft: action('Channels: swipe left', 'msg:share_message'),
  threadRight: action('Threads: swipe right', 'msg:later'),
  threadLeft: action('Threads: swipe left', 'msg:share_message'),
  activityRight: action('Activity: swipe right', 'act:read'),
  activityLeft: action('Activity: swipe left', ''),
  threshold: {
    type: 'number',
    label: 'Swipe distance',
    description: 'How far (px) a message has to move before letting go runs the action.',
    default: 90,
    min: 40,
    max: 200,
  },
  runAt: {
    type: 'select',
    label: 'Run the action',
    default: 'release',
    options: [
      { value: 'release', label: 'When you let go past the line' },
      { value: 'threshold', label: 'As soon as it crosses the line' },
    ],
  },
  flick: {
    type: 'boolean',
    label: 'Quick flicks',
    description: 'A fast flick runs the action even when it ends short of the line.',
    default: true,
  },
  haptics: {
    type: 'boolean',
    label: 'Haptic feedback',
    description: 'Taps the trackpad once when the swipe crosses the line. Slack desktop on a Mac only.',
    default: true,
  },
  direction: {
    type: 'select',
    label: 'Scroll direction',
    description: 'Match the Natural scrolling setting in System Settings > Trackpad.',
    default: 'natural',
    options: [
      { value: 'natural', label: 'Natural' },
      { value: 'reversed', label: 'Not natural' },
    ],
  },
} as const satisfies SettingsSchema;
