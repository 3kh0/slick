import type { SlackChannel } from '$slick';
import { isCombo } from '../../shared/shortcut.ts';

export const DEFAULT_KEY = 'Mod+Alt+Enter';
export const kinds = { reply: 'Thread reply', top: 'Top-level message', any: 'Any message' };
export const destinations = {
  stay: 'Stay here',
  close: 'Close thread',
  next: 'Next unread thread in this channel',
  back: 'Return to previous view',
};
export const reminders = {
  off: 'No reminder',
  text: 'From message text',
  '30m': 'In 30 mins',
  '1h': 'In 1 hour',
  '3h': 'In 3 hours',
  tomorrow: 'Tomorrow',
  monday: 'Monday',
  custom: 'Custom…',
};

export type Rule = {
  enabled: boolean;
  kind: keyof typeof kinds;
  where: string;
  key: string;
  copy: boolean;
  list: 'none' | 'saved' | 'todo';
  reminder: keyof typeof reminders;
  unfollow: boolean;
  navigation: keyof typeof destinations;
};

export const emptyRule: Rule = {
  enabled: true,
  kind: 'reply',
  where: 'any',
  key: '',
  copy: false,
  list: 'none',
  reminder: 'off',
  unfollow: false,
  navigation: 'stay',
};
export const defaultRule: Rule = { ...emptyRule, key: DEFAULT_KEY, navigation: 'close' };

export function resolveKey(key: string, mac: boolean) {
  return key === DEFAULT_KEY ? (mac ? 'Alt+Meta+Enter' : 'Ctrl+Alt+Enter') : key;
}

const editingKeys = new Set(['A', 'C', 'X', 'V', 'Z', 'Y', 'F', 'B', 'I', 'U', 'K']);
const shiftedEditingKeys = new Set(['V', 'Z', 'X', 'C', '7', '8', '9']);
const reservedKeys = new Map([
  ['Meta', editingKeys],
  ['Ctrl', editingKeys],
  ['Shift+Meta', shiftedEditingKeys],
  ['Ctrl+Shift', shiftedEditingKeys],
  ['Alt+Shift+Meta', new Set(['V'])],
]);

export function conflict(key: string, mac: boolean, eventKey?: string) {
  if (!key) return;
  if (key === (mac ? 'Meta+Enter' : 'Ctrl+Enter')) return 'Choose Normal send to use Slack’s send shortcut.';
  if (key === (mac ? 'Shift+Meta+Enter' : 'Ctrl+Shift+Enter')) return 'Slack uses this shortcut to create a snippet.';
  const split = key.lastIndexOf('+');
  const reserved = reservedKeys.get(key.slice(0, split));
  // The recorder stores physical keys, but paste can move with the keyboard layout.
  if (reserved && (reserved.has(key.slice(split + 1)) || (eventKey && reserved.has(eventKey.toUpperCase()))))
    return 'This shortcut is reserved for editing. Choose another shortcut.';
}

export function actionNames(rule: Rule) {
  return [
    rule.copy && 'Copy link',
    rule.list === 'saved' && 'Add to Saved',
    rule.list === 'todo' && 'Add to To-dos',
    rule.reminder !== 'off' && `Reminder · ${reminders[rule.reminder]}`,
    rule.unfollow && 'Unfollow thread',
    rule.navigation !== 'stay' && destinations[rule.navigation],
  ].filter(Boolean);
}

export function validRule(rule: Rule) {
  return (
    !!rule &&
    Object.hasOwn(kinds, rule.kind) &&
    Object.hasOwn(destinations, rule.navigation) &&
    Object.hasOwn(reminders, rule.reminder) &&
    [rule.enabled, rule.copy, rule.unfollow].every((v) => typeof v === 'boolean') &&
    ['none', 'saved', 'todo'].includes(rule.list) &&
    typeof rule.where === 'string' &&
    /^(?:any|dm|[CGD][A-Z0-9]+|#[^\s#]{1,100})$/.test(rule.where) &&
    (rule.key === '' || rule.key === DEFAULT_KEY || isCombo(rule.key, true)) &&
    (rule.kind === 'reply' || (!rule.unfollow && rule.navigation !== 'close' && rule.navigation !== 'next')) &&
    (rule.reminder === 'off' || rule.list === 'todo') &&
    actionNames(rule).length > 0
  );
}

export function readRules(value: string): Rule[] {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((rule) => {
        if (rule?.list !== undefined || typeof rule?.saved !== 'boolean' || typeof rule.todo !== 'boolean') return rule;
        const { saved, todo, ...rest } = rule;
        return { ...rest, list: todo ? 'todo' : saved ? 'saved' : 'none' };
      })
      .filter(validRule);
  } catch {}
  return [];
}

export function isDM(id: string, channel?: SlackChannel) {
  return id.startsWith('D') || !!(channel?.is_im || channel?.is_mpim);
}

function matchesPlace(where: string, id: string, channel?: SlackChannel) {
  if (where === 'any' || where === id) return true;
  if (isDM(id, channel)) return where === 'dm';
  if (!where.startsWith('#') || !channel?.name) return false;
  const name = channel.name.toLowerCase();
  const parts = where.slice(1).toLowerCase().split('*');
  if (parts.length === 1) return name === parts[0];
  if (!name.startsWith(parts[0])) return false;
  let offset = parts[0].length;
  for (const part of parts.slice(1, -1)) {
    const index = name.indexOf(part, offset);
    if (index < 0) return false;
    offset = index + part.length;
  }
  return name.slice(offset).endsWith(parts.at(-1)!);
}

export type Target = { channelId: string; threadTs?: string; channel?: SlackChannel };
export function match(rules: Rule[], target: Target, key: string, mac: boolean, eventKey?: string) {
  if (conflict(key, mac, eventKey)) return;
  return rules.find(
    (r) =>
      r.enabled &&
      resolveKey(r.key, mac) === key &&
      (r.kind === 'any' || r.kind === (target.threadTs ? 'reply' : 'top')) &&
      matchesPlace(r.where, target.channelId, target.channel),
  );
}

export function blockedBy(rules: Rule[], index: number, rule: Rule, mac: boolean, location = rule.where) {
  return rules.findIndex(
    (r, i) =>
      i < index &&
      r.enabled &&
      resolveKey(r.key, mac) === resolveKey(rule.key, mac) &&
      (r.kind === 'any' || r.kind === rule.kind) &&
      (r.where === 'any' ||
        r.where === rule.where ||
        (location.startsWith('#') &&
          !location.includes('*') &&
          matchesPlace(r.where, rule.where, { name: location.slice(1) }))),
  );
}
