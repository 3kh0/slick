export const ICONS = [
  { id: 'slick', label: 'Slick', author: 'Echo' },
  { id: 'inverted', label: 'Slick Inverted', author: 'JosTheDude' },
  { id: 'slack', label: 'Slack', author: 'Slack' },
  { id: 'slack-inverted', label: 'Slack Inverted', author: 'Slack' },
  { id: 'pride', label: 'Pride', author: 'JosTheDude' },
  { id: 'pride-inverted', label: 'Pride Inverted', author: 'JosTheDude' },
] as const;

export const SLACK_ICONS = new Set<string>(['slack', 'slack-inverted']);

export type Theme = 'light' | 'dark';
export type ImportResult = 'saved' | 'cancelled' | 'unreadable' | 'failed';

/** ICONS lists each design right before its inverted partner. */
export function pairedIcon(icon: string, dark: boolean): string {
  const index = ICONS.findIndex((entry) => entry.id === icon);
  return index < 0 ? icon : ICONS[index - (index % 2) + Number(dark)].id;
}
