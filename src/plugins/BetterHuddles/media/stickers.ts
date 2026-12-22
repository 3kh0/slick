export const stickers = {
  raised_hand: { emoji: '✋', label: 'Raise hand' },
  coffee: { emoji: '☕', label: 'Be right back' },
  '+1': { emoji: '👍', label: 'Yes' },
  '-1': { emoji: '👎', label: 'No' },
  white_check_mark: { emoji: '✅', label: 'Done' },
};
export type Sticker = keyof typeof stickers;

export function stickerName(value: string): Sticker | null {
  const name = value.replace(/::skin-tone-[2-6]$/, '');
  if (name === 'hand') return 'raised_hand';
  if (name === 'thumbsup') return '+1';
  if (name === 'thumbsdown') return '-1';
  return Object.hasOwn(stickers, name) ? (name as Sticker) : null;
}
