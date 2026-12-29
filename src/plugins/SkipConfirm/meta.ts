import type { PluginCategory, SettingsSchema } from '$slick';

export const id = 'SkipConfirm';
export const pluginName = 'Skip Confirm';
export const description = 'Choose which Slack confirmations to skip, either every time or while holding a key.';
export const category: PluginCategory = 'messages';
export const authors = ['rowan'] as const;
export const defaultEnabled = false;

const mode = (label: string, initial: 'hold' | 'ask', hint?: string) => ({
  type: 'select' as const,
  label,
  description: hint,
  default: initial,
  options: [
    { value: 'ask', label: 'Ask' },
    { value: 'hold', label: 'Hold key' },
    { value: 'always', label: 'Always skip' },
  ],
});

export const settings = {
  key: {
    type: 'text',
    label: 'Hold key',
    description: 'Hold while choosing an action set to Hold key. Hold For Actions also uses Shift by default.',
    default: 'shift',
    hidden: true,
    maxLength: 64,
  },
  deleteMessage: mode('Delete my messages', 'hold', 'Only individual messages you sent. Deletion cannot be undone.'),
  quickDelete: {
    type: 'boolean',
    label: 'Show a quick-delete button',
    description:
      'Hold the key to show a trash button on your messages. Clicking it deletes immediately. Hidden when deletion is set to Ask.',
    default: true,
  },
  preview: mode('Remove a link preview', 'hold', 'Removes just the preview without blocking future links.'),
  unpin: mode('Unpin a message', 'hold'),
  broadcast: mode('Remove my reply from the channel', 'ask', 'The original reply stays in the thread.'),
  draft: mode('Delete a draft', 'ask'),
  scheduled: mode('Delete a scheduled message', 'ask', 'Deletes the message without offering to save it as a draft.'),
  later: mode('Remove an item from Later', 'hold'),
} as const satisfies SettingsSchema;

export type Action = Exclude<keyof typeof settings, 'key' | 'quickDelete'>;
