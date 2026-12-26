import { toMrkDwn, toPlain, type SlackBlock } from './mrkdwn.ts';

export type Quill = {
  getFormat(index: number, length: number): Record<string, unknown>;
  getContents(index: number, length: number): { ops: { insert: unknown }[] };
  getSelection(focus?: boolean): { index: number; length: number } | null;
  getLine(index: number): [Line, number];
  getLines(index: number, length: number): Line[];
  getIndex(line: Line): number;
  getText(index?: number, length?: number): string;
  getBounds(index: number): DOMRect;
  insertText(index: number, text: string, source: string): void;
  deleteText(index: number, length: number, source: string): void;
  setSelection(index: number, length: number, source: string): void;
  setContents(ops: unknown[], source: string): void;
  on(event: string, fn: (range: unknown) => void): void;
  once(event: string, fn: () => void): void;
  off(event: string, fn: (range: unknown) => void): void;
};
type Line = { length(): number };

export const OPTS: Record<string, { nam?: string; ref?: string; power?: boolean }> = {
  // Also defines order in settings
  context: { nam: 'Context blocks' },
  collapse: { nam: 'Collapsible blocks' },
  expand: { ref: 'collapse' },
  button: { nam: 'Button blocks' },
  image: { nam: 'Image blocks' },
  card: { nam: 'Card blocks' },
  section: { nam: 'Section blocks' },

  client: { nam: 'Client-specific blocks', power: true },
  json: { nam: 'Custom JSON blocks', power: true },
};

export const validNames: Record<string, string[]> = {
  // Also defines order in popup
  context: [],
  collapse: ['subtitle', 'contents'],
  expand: ['subtitle', 'contents'],
  button: ['url', 'hover', 'style', 'whitelist'],
  image: ['url', 'title'],
  card: ['title', 'subtitle', 'image', 'subtext'],
  section: ['right'],

  client: ['desktop', 'ios', 'android'],
  json: [],
};
export const GROUP_DESC = 'Another element in a grouped layout';
const comb = (keys: string[], val: string) => Object.fromEntries(keys.map((k) => [k, val]));
export const descriptions: Record<string, string> = {
  '': 'Close the fence block',
  '+': 'Close the sub-fence block',
  context: 'Small grey text',
  collapse: 'Collapsible section, starts closed',
  expand: 'Collapsible section, starts open',
  ...comb(['collapse+subtitle', 'expand+subtitle', 'card+subtitle'], 'Smaller text under the title'),
  ...comb(['collapse+contents', 'expand+contents'], "The section's body"),
  button: 'A clickable button linking to a url',
  'button+url': 'The URL the button will go to',
  'button+hover': 'Text on hover if url is not set',
  'button+style': 'Change the style to `primary` or `danger` (when has a url)',
  'button+whitelist': 'User mentions who are able to see the button. Not private!',
  image: 'An image embedded in the middle of your message',
  'image+url': 'The url (or slack file id) of the image',
  'image+title': 'The title of the image, displayed above',
  card: 'Text &/or an image in a bubble layout',
  'card+title': 'The title of the card',
  'card+image': 'The URL of an image to display',
  'card+subtext': 'Text shown below the body',
  section: '1-2 columns of text with an optional accessory',
  'section+right': 'The text in the other column',

  client: 'Sections only visible on a specific client',
  'client+desktop': 'Content that will only appear on desktop',
  'client+ios': 'Content that will only appear on IOS',
  'client+android': 'Content that will only appear on Android',
  json: 'Custom block JSON',
};
export const powerSubBlocks = ['button+whitelist'];
export const groupable: Record<string, string[]> = {
  card: ['card'],
  button: ['button'],
  section: ['button', 'image'],
};
export const mxgroupln: Record<string, number> = {
  // Max items in group, including this one
  card: 10,
  button: 25,
  section: 2,
};

type Parts = Record<string, SlackBlock[]>;
function parseChangeBlocks(blocks: Parts, type: string): SlackBlock[] {
  const nam = type.toLowerCase();
  switch (nam) {
    case 'context':
      return [
        {
          type: 'context',
          elements: [
            {
              type: 'mrkdwn',
              text: toMrkDwn(blocks[''] ?? []) || EMPTY,
            },
          ],
        },
      ];
    case 'expand':
    case 'collapse':
      const subtitle = toMrkDwn(blocks['subtitle'] ?? []);
      return [
        {
          type: 'container',
          rich_text_title: {
            type: 'rich_text',
            elements: (blocks[''] ?? []).filter((item) => item.type === 'rich_text').flatMap((item) => item.elements),
          },
          ...(subtitle && { subtitle: { type: 'mrkdwn', text: subtitle } }),
          child_blocks: ensureNotEmpty(blocks['contents'] ?? []),
          is_collapsible: true,
          default_collapsed: nam == 'collapse',
        },
      ];
    case 'client':
      var cases = [];
      for (const typ of ['desktop', 'ios', 'android']) {
        if (blocks[typ]?.length)
          cases.push({
            conditions: [{ type: 'client', op: '=', value: typ }],
            blocks: blocks[typ],
          });
      }
      if (!cases.length) cases = [{ conditions: [{ type: 'client', op: '=', value: '' }], blocks: blocks[''] ?? [] }];
      return [{ type: 'condition', default: blocks[''] ?? [], cases: cases }];
    case 'card':
      const card: SlackBlock = { type: 'card' };

      if (blocks['']?.length) card['body'] = { type: 'mrkdwn', text: toMrkDwn(blocks['']) || EMPTY };
      if (blocks['title']) card['title'] = { type: 'mrkdwn', text: toMrkDwn(blocks['title'] ?? []) || EMPTY };
      if (blocks['subtitle']) card['subtitle'] = { type: 'mrkdwn', text: toMrkDwn(blocks['subtitle'] ?? []) || EMPTY };
      if (blocks['image']?.length)
        card['hero_image'] = { type: 'image', image_url: toPlain(blocks['image'] ?? []), alt_text: 'An image' };
      if (!card['body'] && !card['hero_image'] && !card['title'] && !card['actions'])
        card['body'] = { type: 'plain_text', text: EMPTY };

      if (blocks['subtext']) card['subtext'] = { type: 'mrkdwn', text: toMrkDwn(blocks['subtext'] ?? []) || EMPTY };
      return [card];
    case 'button':
      const btn: SlackBlock = {
        type: 'button',
        text: { type: 'plain_text', text: toPlain(blocks[''] ?? []) || EMPTY },
      };
      if (blocks['url']?.length) btn['url'] = toPlain(blocks['url'] ?? []);
      else {
        btn['disabled'] = true;
        const hovertxt = toPlain(blocks['hover'] ?? []);
        if (hovertxt) {
          btn['url'] = 'https://example.com'; // It needs a url, but it's disabled anyways, so who cares
          btn['disabled_reason'] = { type: 'plain_text', text: hovertxt };
        }
      }
      const style = toPlain(blocks['style'] ?? []);
      if (style === 'primary' || style === 'danger') btn['style'] = style;
      const uids = toPlain(blocks['whitelist'] ?? []).match(/(?<=@)U[A-Z0-9]+/g);
      if (uids?.length) btn['visible_to_user_ids'] = uids;
      return [{ type: 'actions', elements: [btn] }];
    case 'image':
      const url = toPlain(blocks['url'] ?? []);
      const title = toPlain(blocks['title'] ?? []);
      return [
        {
          type: 'image',
          alt_text: toPlain(blocks[''] ?? []),
          ...(url.startsWith('F') ? { slack_file: { id: url } } : { image_url: url }),
          ...(title ? { title: { type: 'plain_text', text: title } } : {}),
        },
      ];
    case 'section':
      const left = { type: 'mrkdwn', text: toMrkDwn(blocks[''] ?? []) };
      const righttxt = toMrkDwn(blocks['right'] ?? []);
      if (righttxt) return [{ type: 'section', fields: [left, { type: 'mrkdwn', text: righttxt }] }];
      return [{ type: 'section', text: left }];
    case 'json':
      let data;
      try {
        data = JSON.parse(toPlain(blocks[''] ?? []));
      } catch {
        return blocks[''] ?? [];
      }
      if (Array.isArray(data)) return data;
      if (data.blocks) return data.blocks;
      return [data];
    default:
      return blocks[''] ?? [];
  }
}

function groupBlocks(groups: [Parts, string][], type: string) {
  if (groups.length === 0) return [];
  if (groups.length === 1) return parseChangeBlocks(groups[0][0], type);

  const flat = () => groups.flatMap(([blocks, thistype]) => parseChangeBlocks(blocks, thistype));
  switch (type) {
    case 'card':
      return [{ type: 'carousel', elements: flat() }];
    case 'button':
      return [
        {
          type: 'actions',
          elements: groups.flatMap(([blocks, thistype]) => parseChangeBlocks(blocks, thistype)[0].elements[0]),
        },
      ];
    case 'section':
      let acctyp = groups[1][1];
      let acry = parseChangeBlocks(groups[1][0], acctyp)[0]; // By this point groups.length > 1
      if (acctyp == 'button') acry = acry.elements[0];
      return [
        {
          ...parseChangeBlocks(groups[0][0], 'section')[0],
          accessory: acry,
        },
      ];
    default:
      return flat();
  }
}

const EMPTY = '\u200B';
const EMPTY_RICH_TEXT_ELMS = [{ type: 'rich_text_section', elements: [{ type: 'text', text: EMPTY }] }];
function ensureNotEmpty(blocks: SlackBlock[]) {
  if (!blocks.length) {
    blocks.unshift({ type: 'rich_text', elements: EMPTY_RICH_TEXT_ELMS });
  }
  for (const blk of blocks) {
    if (blk.type === 'rich_text' && !blk.elements.length) {
      blk.elements = EMPTY_RICH_TEXT_ELMS;
    }
  }
  return blocks;
}

export function parseSendBlocks(blocks: SlackBlock[], fenceRe: RegExp) {
  var end: SlackBlock[] = [];
  var buildout: Parts = {};
  var out: SlackBlock[] = [];
  let group: [Parts, string][] = [];
  var fenced = '';
  var groupfence = '';
  let key = '';
  let changed = false;
  let invalid = false;
  function finish(next: string) {
    const isGroup = next.startsWith('&');
    const isSub = next.startsWith('+');
    if (isGroup) {
      next = next.slice(1);
      if (!groupable[groupfence]?.includes(next) || group.length + 1 >= mxgroupln[groupfence]) invalid = true;
    } else if (isSub) {
      if (!fenced || (next !== '+' && !validNames[fenced].includes(next.slice(1)))) invalid = true;
    } else if (next && !Object.hasOwn(validNames, next)) invalid = true;
    if (invalid) return;
    if (fenced) {
      if (out.length) (buildout[key] ??= []).push(...out);
      if (isSub) key = next.slice(1);
      else {
        group.push([buildout, fenced]);
        buildout = {};
        key = '';
        if (!isGroup) {
          end.push(...groupBlocks(group, groupfence));
          group = [];
        }
      }
    } else {
      end.push(...out);
    }
    out = [];
    if (!isSub) {
      fenced = next;
      if (!isGroup) groupfence = fenced;
    }
  }
  for (const it of blocks) {
    if (it.type !== 'rich_text') out.push(it);
    else {
      var sub: SlackBlock[] = [];
      function subfinish() {
        if (!sub.length) return;
        out.push({ type: 'rich_text', elements: sub });
        sub = [];
      }
      for (const subit of it.elements) {
        if (subit.type !== 'rich_text_section') sub.push(subit);
        else {
          var subsub: SlackBlock[] = [];
          function subsubfinish() {
            if (!subsub.length) return;
            sub.push({ type: 'rich_text_section', elements: subsub });
            subsub = [];
          }
          var subsubsub: SlackBlock[] = [];
          var skip = false;
          // skip needs to be reset after this function is called
          function subsubsubfinish() {
            if (!subsubsub.length) return;
            const m = !skip && fenceRe.exec(subsubsub.reduce((acc, e) => acc + e.text, ''));
            if (m) {
              const name = m[1].trim().toLowerCase();
              if (!name && !fenced) invalid = true;
              changed = true;
              // drop the newline before the fence
              const last = subsub.at(-1);
              if (last?.type === 'text' && last.text.endsWith('\n')) {
                subsub.pop();
                if (last.text.length > 1) subsub.push({ ...last, text: last.text.slice(0, -1) });
              }
              subsubfinish();
              subfinish();
              finish(name);
            } else {
              subsub.push(...subsubsub);
            }
            subsubsub = [];
          }
          for (const subsubit of subit.elements) {
            if (subsubit.type !== 'text' || subsubit.style?.code) {
              subsubsubfinish();
              subsub.push(subsubit);
              skip = subsubit.type !== 'text' || !subsubit.text.endsWith('\n');
            } else {
              for (const text of subsubit.text.split(/(?<=\n)/)) {
                subsubsub.push({ ...subsubit, text });
                if (text.endsWith('\n')) {
                  subsubsubfinish();
                  skip = false;
                }
              }
            }
          }
          subsubsubfinish();
          subsubfinish();
        }
      }
      subfinish();
    }
  }
  if (!changed || invalid) return blocks;
  finish('');
  return ensureNotEmpty(end);
}

function isPlainLine(quill: Quill, start: number) {
  const f = quill.getFormat(start, 1);
  if (f.list || f.blockquote || f['code-block'] || f.code) return false;
  const first = quill.getContents(start, 1).ops[0]?.insert;
  return typeof first === 'string';
}
export function getSuggestions(quill: Quill, fenceRe: RegExp, available: string[], power: boolean) {
  const range = quill.getSelection();
  if (!range || range.length) return null;
  const [line, offset] = quill.getLine(range.index);
  if (!line) return null;

  const lineStart = range.index - offset;
  if (!isPlainLine(quill, lineStart)) return null;

  const before = quill.getText(lineStart, offset + 1);
  if (!before.endsWith('\n')) return null;
  const m = fenceRe.exec(before.substring(0, before.length - 1));
  if (!m) return null;
  const sofar = m[1].trim().toLowerCase();

  let fenced = '';
  let groupfence = '';
  let groupamnt = 0;
  for (const aboveLine of quill.getLines(0, lineStart)) {
    const start = quill.getIndex(aboveLine);
    if (!isPlainLine(quill, start)) continue;
    const m2 = fenceRe.exec(quill.getText(start, aboveLine.length() - 1));
    if (!m2) continue;
    const nam = m2[1].trim().toLowerCase();
    if (!nam) {
      groupfence = fenced = '';
      groupamnt = 0;
    } else if (nam[0] === '&') {
      const nampart = nam.substring(1);
      fenced =
        groupamnt < (mxgroupln[groupfence] ?? -1) && (groupable[groupfence] ?? []).includes(nampart) ? nampart : '';
      groupamnt += 1;
    } else if (nam[0] !== '+') {
      groupfence = fenced = Object.hasOwn(validNames, nam) ? nam : '';
      groupamnt = 1;
    }
  }

  let items: string[] = [];

  const allowed = !!fenced && available.includes(fenced);
  var subBlocks = (allowed ? (validNames[fenced] ?? []) : []).map((k) => fenced + '+' + k);
  if (!power) subBlocks = subBlocks.filter((k) => !powerSubBlocks.includes(k));
  const grouped = (allowed && groupamnt < (mxgroupln[groupfence] ?? -1) ? (groupable[groupfence] ?? []) : []).map(
    (k) => '&' + k,
  );

  if (!sofar) {
    items = [
      '',
      ...grouped,
      ...(allowed ? ['+'] : []),
      ...subBlocks,
      ...Object.keys(validNames).filter((k) => available.includes(k)),
    ].filter((k) => k.startsWith(sofar));
  } else if (sofar.startsWith('&')) {
    items = grouped.filter((k) => k.startsWith(sofar));
  } else if (sofar.startsWith('+')) {
    if (allowed) {
      if (sofar == '+') items = ['+', ...subBlocks];
      else {
        const sf2 = fenced + sofar;
        items = subBlocks.filter((k) => k.startsWith(sf2));
      }
    }
  } else {
    items = Object.keys(validNames).filter((k) => k.startsWith(sofar) && available.includes(k));
  }

  return { remove: m[1].length, items };
}
