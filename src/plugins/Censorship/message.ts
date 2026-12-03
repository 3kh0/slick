// Slack message walk for the AdvancedProfanityFilter port. Same shape as
// Censorship's: transform the display strings Slack draws from, leave ids,
// types and timestamps alone, and copy only when something matched.

import type Filter from './filter.ts';

/** Fields Slack draws from; ids, types and timestamps are left alone. */
const TEXT_FIELDS = [
  'text',
  'blocks',
  'blocksProcessed',
  'attachments',
  'extracts',
  'blocks_extracts',
  'blocks_extracts_typed',
] as const;
const TEXT_KEYS = new Set(['text', 'fallback', 'title', 'pretext', 'footer']);
// rich text elements and plain_text objects hold literal text, so < and : there are not mrkdwn
const LITERAL_TYPES = new Set(['text', 'plain_text', 'link']);

// mrkdwn links, mentions and emoji codes: filter only a link's label, never its target or the code
const TOKEN = /<[^<>\n]*>|:[\w+'-]+:/g;

function filterToken(token: string, filter: Filter): string {
  const bar = token.indexOf('|');
  if (token[0] !== '<' || bar < 0) return token;
  return `${token.slice(0, bar + 1)}${filter.replaceText(token.slice(bar + 1, -1))}>`;
}

export function filterString(value: string, filter: Filter): string {
  if (!value.includes('<') && !value.includes(':')) return filter.replaceText(value);
  let out = '';
  let last = 0;
  for (const match of value.matchAll(TOKEN)) {
    if (match.index > last) out += filter.replaceText(value.slice(last, match.index));
    out += filterToken(match[0], filter);
    last = match.index + match[0].length;
  }
  if (last < value.length) out += filter.replaceText(value.slice(last));
  return out;
}

/** Same structure with every display string filtered, or `value` itself if nothing matched. */
export function filterDeep(value: unknown, filter: Filter): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const out = filterDeep(item, filter);
      if (out !== item) changed = true;
      return out;
    });
    return changed ? next : value;
  }
  if (!value || typeof value !== 'object') return value;

  const literal = LITERAL_TYPES.has((value as { type?: unknown }).type as string);
  let next: Record<string, unknown> | null = null;
  for (const [key, item] of Object.entries(value)) {
    const out =
      TEXT_KEYS.has(key) && typeof item === 'string'
        ? literal
          ? filter.replaceText(item)
          : filterString(item, filter)
        : filterDeep(item, filter);
    if (out === item) continue;
    next ??= { ...(value as Record<string, unknown>) };
    next[key] = out;
  }
  return next ?? value;
}

export function filterMessage<T extends Record<string, unknown>>(msg: T | undefined, filter: Filter): T | undefined {
  if (!msg) return msg;

  let next: Record<string, unknown> | null = null;
  for (const field of TEXT_FIELDS) {
    if (!Object.hasOwn(msg, field)) continue;
    const value = msg[field];
    const out = typeof value === 'string' ? filterString(value, filter) : filterDeep(value, filter);
    if (out === value) continue;
    next ??= { ...msg };
    next[field] = out;
  }
  return (next as T | null) ?? msg;
}
