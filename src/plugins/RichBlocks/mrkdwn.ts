export type SlackBlock = Record<string, any>;
const esc = (s = '') => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function toPlain(blocks: SlackBlock[]) {
  if (!Array.isArray(blocks)) return '';

  return blocks
    .map(blockToPlain)
    .filter((s) => s && s.trim().length > 0)
    .join('\n')
    .trim();
}

function blockToPlain(block: SlackBlock) {
  if (!block || typeof block !== 'object') return '';

  switch (block.type) {
    case 'section': {
      const parts = [];
      if (block.text) parts.push(block.text?.text || '');
      if (Array.isArray(block.fields)) {
        parts.push(
          block.fields
            .map((t: SlackBlock) => t?.text || '')
            .filter(Boolean)
            .join('\n'),
        );
      }
      return parts.filter(Boolean).join('\n');
    }

    case 'header':
      return block.text?.text || '';

    case 'context':
      return (block.elements || [])
        .filter((el: SlackBlock) => el.type === 'mrkdwn' || el.type === 'plain_text')
        .map((t: SlackBlock) => t?.text || '')
        .filter(Boolean)
        .join(' ');

    case 'markdown':
      return block.text || '';

    case 'rich_text':
      return (block.elements || [])
        .map((el: SlackBlock) =>
          (el.type === 'rich_text_list' ? plainText(el) : (el.elements || []).map(plainText).join('')).replace(
            /\n$/,
            '',
          ),
        )
        .filter(Boolean)
        .join('\n');

    default:
      return ''; // non-text block
  }
}

export function toMrkDwn(blocks: SlackBlock[]) {
  if (!Array.isArray(blocks)) return '';

  return blocks
    .map(blockToMrkDwn)
    .filter((s) => s && s.trim().length > 0)
    .join('\n\n');
}

function blockToMrkDwn(block: SlackBlock) {
  if (!block || typeof block !== 'object') return '';

  switch (block.type) {
    case 'section': {
      const parts = [];
      if (block.text) parts.push(block.text?.text || '');
      if (Array.isArray(block.fields)) {
        parts.push(
          block.fields
            .map((t: SlackBlock) => t?.text || '')
            .filter(Boolean)
            .join('\n'),
        );
      }
      return parts.filter(Boolean).join('\n');
    }

    case 'header':
      return block.text ? `*${block.text?.text || ''}*` : '';

    case 'context':
      return (block.elements || [])
        .filter((el: SlackBlock) => el.type === 'mrkdwn' || el.type === 'plain_text')
        .map((t: SlackBlock) => t?.text || '')
        .filter(Boolean)
        .join(' ');

    case 'markdown':
      return block.text || '';

    case 'rich_text':
      return (block.elements || []).map(richTextElementToMrkDwn).filter(Boolean).join('\n');

    default: // TODO: Convert back to fences
      return ''; // non-text block
  }
}

function richTextElementToMrkDwn(el: SlackBlock, indent = 0) {
  if (!el) return '';

  switch (el.type) {
    case 'rich_text_section':
      return inlineElementsToMrkDwn(el.elements);

    case 'rich_text_quote':
      return inlineElementsToMrkDwn(el.elements)
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');

    case 'rich_text_preformatted':
      return '```\n' + esc((el.elements || []).map(plainText).join('')) + '\n```';

    case 'rich_text_list': {
      const level = el.indent || indent;
      const pad = '    '.repeat(level);
      return (el.elements || [])
        .map((item: SlackBlock, i: number) => {
          const marker = el.style === 'ordered' ? `${(el.offset ?? 0) + i + 1}.` : '•';
          return `${pad}${marker} ${inlineElementsToMrkDwn(item.elements)}`;
        })
        .join('\n');
    }

    default:
      return '';
  }
}

function inlineElementsToMrkDwn(elements: SlackBlock[]) {
  return (elements || []).map(inlineElementToMrkDwn).join('').replace(/\n$/, '');
}
function inlineElementToMrkDwn(el: SlackBlock) {
  switch (el.type) {
    case 'text':
      return applyStyle(esc(el.text), el.style);
    case 'link': {
      const label = el.text ? applyStyle(esc(el.text), el.style) : null;
      return label ? `<${el.url}|${label}>` : `<${el.url}>`;
    }
    case 'user':
      return applyStyle(`<@${el.user_id}>`, el.style);
    case 'usergroup':
      return applyStyle(`<!subteam^${el.usergroup_id}>`, el.style);
    case 'channel':
      return applyStyle(`<#${el.channel_id}>`, el.style);
    case 'broadcast':
      return `<!${el.range}>`;
    case 'emoji':
      return `:${el.name}:`;
    case 'color':
      return applyStyle(el.value, el.style);
    default:
      return ''; // e.g. date: ignored for now
  }
}

function plainText(el: SlackBlock) {
  switch (el.type) {
    case 'text':
      return el.text || '';
    case 'emoji':
      return `:${el.name}:`;
    case 'link':
      return el.url || '';
    case 'color':
      return el.value || '';
    case 'user':
      return '@' + el.user_id;
    case 'usergroup':
      return '@' + el.usergroup_id;
    case 'broadcast':
      return '@' + el.range;
    case 'channel':
      return '#' + el.channel_id;
    case 'rich_text_section':
      return (el.elements || []).map(plainText).join('');
    case 'rich_text_list':
      return el.elements.map(plainText).join('\n');
    default:
      return '';
  }
}

/**
 * mrkdwn markers must hug the text, so leading/trailing whitespace is moved
 * outside the markers (e.g. " hi " -> " *hi* ").
 */
function applyStyle(text: string, style?: Record<string, boolean>) {
  if (!style || !text) return text;

  const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  const [, lead, core, trail] = match;
  if (!core) return text;

  let out = core;
  if (style.code) out = `\`${out}\``;
  if (style.bold) out = `*${out}*`;
  if (style.italic) out = `_${out}_`;
  if (style.strike) out = `~${out}~`;

  return lead + out + trail;
}
