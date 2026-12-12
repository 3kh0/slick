import { isCombo } from './shortcut.ts';

/** Per-account display preferences; credential-free, kept in plugin storage. */
export type AccountPrefs = Record<string, { color?: string; shortcut?: string }>;

export const ACCOUNT_COLORS = ['#e8912d', '#2bac76', '#e01e5a', '#1d9bd1', '#9b59b6', '#ecb22e'];

const HEX = /^#[0-9a-f]{6}$/i;

export function accountColor(prefs: AccountPrefs, accountId: string, order: { accountId: string }[]): string {
  const chosen = prefs[accountId]?.color;
  if (chosen && HEX.test(chosen)) return chosen;
  const index = Math.max(
    0,
    order.findIndex((entry) => entry.accountId === accountId),
  );
  return ACCOUNT_COLORS[index % ACCOUNT_COLORS.length]!;
}

export function readPrefs(value: unknown): AccountPrefs {
  if (!value || typeof value !== 'object') return {};
  const prefs: AccountPrefs = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    const { color, shortcut } = (entry ?? {}) as { color?: unknown; shortcut?: unknown };
    const next: AccountPrefs[string] = {};
    if (typeof color === 'string' && HEX.test(color)) next.color = color;
    if (isCombo(shortcut)) next.shortcut = shortcut;
    if (next.color || next.shortcut) prefs[id] = next;
  }
  return prefs;
}

/** Gives one account a shortcut, taking it from any other account that had it. */
export function withShortcut(prefs: AccountPrefs, accountId: string, shortcut: string | null): AccountPrefs {
  const next: AccountPrefs = {};
  for (const [id, entry] of Object.entries(prefs)) {
    const { shortcut: own, ...rest } = entry;
    const keep = id === accountId ? shortcut : own === shortcut ? null : own;
    next[id] = keep ? { ...rest, shortcut: keep } : rest;
  }
  if (!next[accountId] && shortcut) next[accountId] = { shortcut };
  return next;
}

export function accountForShortcut(prefs: AccountPrefs, combo: string): string | undefined {
  return Object.entries(prefs).find(([, entry]) => entry.shortcut === combo)?.[0];
}
