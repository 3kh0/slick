import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'AccountSwitcher';
export const pluginName = 'Account Switcher';
export const description = 'Switch between saved accounts, or send and react as them without switching';
export const category: PluginCategory = 'app';
export const authors = ['rowan'] as const;
export const defaultEnabled = false;

export const settings = {
  sendAs: {
    type: 'boolean',
    label: 'Send as other accounts',
    description:
      'Adds an account picker to the message box. Messages, reactions, edits, uploads and slash commands go out as the account you pick. Desktop only.',
    default: false,
  },
  restore: {
    type: 'select',
    label: 'Switch back to your main account',
    default: 'never',
    when: { setting: 'sendAs', is: true },
    options: [
      { value: 'never', label: 'Only when I switch' },
      { value: 'send', label: 'After each message' },
      { value: 'navigate', label: 'When I change conversation' },
      { value: 'timeout', label: 'After a few idle minutes' },
    ],
  },
  restoreMinutes: {
    type: 'number',
    label: 'Idle minutes before switching back',
    default: 10,
    min: 1,
    max: 240,
    when: { setting: 'restore', is: 'timeout' },
  },
  liveConnection: {
    type: 'boolean',
    label: 'Live connection for other accounts',
    description:
      "Shows typing as the account you picked, and shows its slash command replies. That account appears active while it's connected.",
    default: true,
    when: { setting: 'sendAs', is: true },
  },
  markRead: {
    type: 'boolean',
    label: 'Mark read on the account you send as',
    description: "Conversations you read are marked read for that account too, if it's in them.",
    default: true,
    when: { setting: 'sendAs', is: true },
  },
} as const satisfies SettingsSchema;
