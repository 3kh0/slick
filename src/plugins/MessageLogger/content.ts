import type { SlackMessage } from '$slick';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function blockText(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return;
  const node = value as Record<string, unknown>;
  switch (node.type) {
    case 'text':
    case 'plain_text':
      return typeof node.text === 'string' ? escape(node.text) : undefined;
    case 'mrkdwn':
      return typeof node.text === 'string' ? node.text : undefined;
    case 'link':
      return typeof node.text === 'string' ? escape(node.text) : typeof node.url === 'string' ? escape(node.url) : '';
    case 'user':
      return typeof node.user_id === 'string' ? `<@${node.user_id}>` : '';
    case 'channel':
      return typeof node.channel_id === 'string' ? `<#${node.channel_id}>` : '';
    case 'emoji':
      return typeof node.name === 'string' ? `:${node.name}:` : '';
    case 'color':
      return typeof node.value === 'string' ? node.value : '';
    case 'broadcast':
      return typeof node.range === 'string' ? `<!${node.range}>` : '';
    case 'usergroup':
      return typeof node.usergroup_id === 'string' ? `<!subteam^${node.usergroup_id}>` : '';
    case 'date':
      return typeof node.fallback === 'string' ? escape(node.fallback) : undefined;
    case 'section':
    case 'header': {
      const parts = [node.text, ...(Array.isArray(node.fields) ? node.fields : [])]
        .map(blockText)
        .filter((text) => text !== undefined);
      return parts.length ? parts.join('\n') : undefined;
    }
    case 'rich_text':
    case 'rich_text_section':
    case 'rich_text_list':
    case 'rich_text_quote':
    case 'rich_text_preformatted': {
      if (!Array.isArray(node.elements)) return;
      const parts = node.elements.map(blockText).filter((text) => text !== undefined);
      return parts.length
        ? parts.join(node.type === 'rich_text' || node.type === 'rich_text_list' ? '\n' : '')
        : undefined;
    }
    default:
      return;
  }
}

export function blocksText(message: SlackMessage): string | undefined {
  if (!Array.isArray(message.blocks)) return;
  const parts = message.blocks.map(blockText).filter((text) => text !== undefined);
  return parts.length ? parts.join('\n') : undefined;
}

const MENTION_TARGET = /^(?:[@#]|!(?:subteam\^|here|channel|everyone))/;

export function messageText(message: SlackMessage | undefined): string {
  if (!message) return '';
  const text = blocksText(message) ?? (typeof message.text === 'string' ? message.text : '');
  return text
    .replace(/<([^>|]+)\|([^>]*)>/g, (_, target: string, label: string) =>
      MENTION_TARGET.test(target) ? `<${target}>` : label,
    )
    .replace(/<([^>]+)>/g, (token, target: string) => (MENTION_TARGET.test(target) ? token : target))
    .replace(/&(amp|lt|gt);/g, (_, entity: string) => ({ amp: '&', lt: '<', gt: '>' })[entity]!)
    .trim();
}

// The bare forms are how older archives stored mentions.
const TOKEN =
  /<(?:[@#][A-Z0-9]+|!(?:subteam\^[A-Z0-9]+|here|channel|everyone))>|!subteam\^[A-Z0-9]+|(?<![\w.])@[UW](?=[A-Z]*\d)[A-Z0-9]{8,}|(?<!\w)#[CG](?=[A-Z]*\d)[A-Z0-9]{8,}|:(?:[+-]1|[a-z0-9_+'-]*[a-z][a-z0-9_+'-]*):(?::skin-tone-\d:)?|(?<!\d):\d+:(?!\d)/g;

/** Truncates without leaving half a mention behind. */
export function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max).replace(/<[@#!][^<>\s]*$/, '') : text;
}

/** Swaps each mention or emoji for one private-use character, so a word diff can't split it. */
export function tokenCodec() {
  const tokens: string[] = [];
  return {
    encode: (text: string) =>
      text.replace(TOKEN, (match) => {
        const token = match.startsWith('<') || match.startsWith(':') ? match : `<${match}>`;
        let index = tokens.indexOf(token);
        if (index < 0) index = tokens.push(token) - 1;
        return String.fromCharCode(0xe000 + index);
      }),
    decode: (text: string): (string | { token: string })[] =>
      text
        .split(/([\ue000-\uf8ff])/)
        .filter(Boolean)
        .map((part) => {
          const token = tokens[part.charCodeAt(0) - 0xe000];
          return token ? { token } : part;
        }),
  };
}

export function hasEvasionPadding(message: SlackMessage | undefined): boolean {
  if (!message || !Array.isArray(message.blocks) || typeof message.text !== 'string') return false;
  if (messageText(message) === messageText({ text: message.text })) return false;
  const padded = (value: unknown): boolean => {
    if (!value || typeof value !== 'object') return false;
    const node = value as Record<string, unknown>;
    if (
      node.type === 'link' &&
      typeof node.text === 'string' &&
      !node.text.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '') &&
      typeof node.url === 'string'
    ) {
      let controls = 0;
      for (let i = 0; i < node.url.length; i++) {
        if (node.url.charCodeAt(i) < 32 && ++controls >= 1024) return true;
      }
    }
    return Array.isArray(node.elements) && node.elements.some(padded);
  };
  return message.blocks.some(padded);
}
