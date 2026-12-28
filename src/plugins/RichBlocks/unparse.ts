import type { SlackBlock } from './mrkdwn.ts';
type Op = { insert: string | object; attributes?: Record<string, unknown> };
type Parser = (text: string) => Op[];
function clear(txt: string) {
  return (txt ?? '').replaceAll('\u200b', '');
}

// Splits ops on "\n", applies the line format to each newline, and ends the last line
function asLines(ops: Op[], lineAttrs = {}) {
  const out: Op[] = [];
  const newline = (attrs?: Op['attributes']) => out.push({ insert: '\n', attributes: { ...attrs, ...lineAttrs } });

  for (const op of ops) {
    if (typeof op.insert !== 'string') {
      out.push(op);
      continue;
    }
    clear(op.insert)
      .split('\n')
      .forEach((text, i) => {
        if (i) newline(op.attributes);
        if (text) out.push({ insert: text, attributes: op.attributes });
      });
  }
  if (out.at(-1)?.insert !== '\n') newline();
  return out;
}

// mdp = MrkDwn Parser
function unparseSectionParts(mdp: Parser, elements: SlackBlock[]): Op[] {
  const mention = (style: Op['attributes'], id: string, label = id) => [
    { insert: `@${label}`, attributes: { ...style, slackmention: { id, label: `@${label}` } } },
  ];

  return elements.flatMap((el) => {
    switch (el.type) {
      case 'mrkdwn':
        return mdp(clear(el.text));
      case 'plain_text':
      case 'text':
        return [{ insert: clear(el.text), attributes: el.style }];
      case 'link':
        return [{ insert: el.text || el.url, attributes: { ...el.style, link: el.url } }];
      case 'user':
        return mention(el.style, el.user_id);
      case 'channel':
        return mention(el.style, el.channel_id);
      case 'usergroup':
        return mention(el.style, el.usergroup_id);
      case 'broadcast':
        return mention(el.style, `BK${el.range}`, el.range);
      case 'emoji':
        return [{ insert: `:${el.name}:`, attributes: el.style }];
      case 'color':
        return [{ insert: el.value, attributes: el.style }];

      default:
        return [];
    }
  });
}

function unparseSections(mdp: Parser, elements: SlackBlock[], lineAttrs = {}): Op[] {
  return elements.flatMap((el) => {
    switch (el.type) {
      case 'rich_text_section':
        return asLines(unparseSectionParts(mdp, el.elements), lineAttrs);
      case 'rich_text_quote':
        return asLines(unparseSectionParts(mdp, el.elements), {
          ...lineAttrs,
          blockquote: true,
          ...(el.border && { border: el.border }),
        });
      case 'rich_text_preformatted':
        return asLines(
          unparseSectionParts(mdp, el.elements).map(({ insert }) => ({ insert })),
          { ...lineAttrs, 'code-block': true },
        );
      case 'rich_text_list':
        return unparseSections(mdp, el.elements, {
          ...lineAttrs,
          list: el.style,
          ...Object.fromEntries(['indent', 'offset', 'border'].filter((key) => el[key]).map((key) => [key, el[key]])),
        });

      default:
        return [];
    }
  });
}

function unparseBlocks(mdp: Parser, fence: string, blocks: SlackBlock[], forceExtra = false, forceJson = false): Op[] {
  const end: Op[] = [];
  const fencesuff = forceExtra ? '&' : '';
  for (const b of blocks) {
    switch (forceJson ? '' : b.type) {
      case 'rich_text':
        end.push(...asLines(unparseSections(mdp, b.elements)));
        break;
      case 'context':
        end.push({ insert: fence + fencesuff + 'context\n' }, ...asLines(unparseSectionParts(mdp, b.elements)), {
          insert: fence + '\n',
        });
        break;
      case 'container':
        end.push(
          { insert: fence + fencesuff + (b.default_collapsed ? 'collapse' : 'expand') + '\n' },
          ...(b.rich_text_title
            ? unparseBlocks(mdp, fence + '!', [b.rich_text_title])
            : asLines(unparseSectionParts(mdp, [b.title]))),
          ...(b.subtitle
            ? [{ insert: fence + '+subtitle\n' }, ...asLines(unparseSectionParts(mdp, [b.subtitle]))]
            : []),
          { insert: fence + '+contents\n' },
          ...unparseBlocks(mdp, fence + '!', b.child_blocks),
          { insert: fence + '\n' },
        );
        break;
      case 'image':
        const main = clear(b.alt_text);
        const imurl = b.image_url ? clear(b.image_url) : null;
        end.push(
          { insert: fence + fencesuff + 'image\n' },
          ...(main ? asLines([{ insert: main + '\n' }]) : []),
          ...(b.title ? [{ insert: fence + '+title\n' }, ...asLines(unparseSectionParts(mdp, [b.title]))] : []),
          ...(imurl
            ? [{ insert: fence + '+url\n' }, ...asLines([{ insert: imurl + '\n' }])]
            : [
                { insert: fence + '+url\n' },
                ...asLines([{ insert: (b.slack_file?.id ?? b.slack_file?.url ?? '') + '\n' }]),
              ]),
          { insert: fence + '\n' },
        );
        break;
      case 'condition':
        end.push({ insert: fence + fencesuff + 'client\n' }, ...unparseBlocks(mdp, fence + '!', b.default));
        for (const c of b.cases) {
          if (c.conditions?.length !== 1) continue;
          const cond = c.conditions[0];
          if (cond.type === 'client' && cond.op === '=' && ['desktop', 'ios', 'android'].includes(cond.value)) {
            end.push({ insert: fence + '+' + cond.value + '\n' }, ...unparseBlocks(mdp, fence + '!', c.blocks));
          }
        }
        end.push({ insert: fence + '\n' });
        break;
      case 'card':
      case 'carousel':
        var fst = !forceExtra;
        for (const c of b.elements ?? [b]) {
          end.push(
            { insert: fence + (fst ? '' : '&') + 'card\n' },
            ...(c.body ? asLines(unparseSectionParts(mdp, [c.body])) : []),
            ...(c.title ? [{ insert: fence + '+title\n' }, ...asLines(unparseSectionParts(mdp, [c.title]))] : []),
            ...(c.subtitle
              ? [{ insert: fence + '+subtitle\n' }, ...asLines(unparseSectionParts(mdp, [c.subtitle]))]
              : []),
            ...(c.hero_image ? [{ insert: fence + '+image\n' }, { insert: clear(c.hero_image.image_url) + '\n' }] : []),
            ...(c.subtext ? [{ insert: fence + '+subtext\n' }, ...asLines(unparseSectionParts(mdp, [c.subtext]))] : []),
          );
          fst = false;
        }
        end.push({ insert: fence + '\n' });
        break;
      case 'button':
      case 'actions':
        var fst = !forceExtra;
        for (const btn of b.elements ?? [b]) {
          const lns = [];
          if (btn.disabled) {
            // When disabled, there is no url (in our parser at least)
            if (btn.disabled_reason)
              lns.push({ insert: fence + '+hover\n' }, ...asLines(unparseSectionParts(mdp, [btn.disabled_reason])));
          } else {
            const url = clear(btn.url);
            if (url) lns.push({ insert: fence + '+url\n' }, { insert: url + '\n' });
          }
          const style = clear(btn.style);
          if (style) lns.push({ insert: fence + '+style\n' }, { insert: style + '\n' });
          if (btn.visible_to_user_ids && btn.visible_to_user_ids.length)
            lns.push(
              { insert: fence + '+whitelist\n' },
              ...asLines(mdp(btn.visible_to_user_ids.map((usr: string) => `<@${usr}>`).join(' '))),
            );
          end.push(
            { insert: fence + (fst ? '' : '&') + 'button\n' },
            ...asLines(unparseSectionParts(mdp, [btn.text])),
            ...lns,
          );
          fst = false;
        }
        end.push({ insert: fence + '\n' });
        break;
      case 'section':
        end.push({ insert: fence + fencesuff + 'section\n' });
        if (b.text) {
          end.push(...asLines(unparseSectionParts(mdp, [b.text])));
        } else if (b.fields.length <= 1) {
          if (b.fields.length) end.push(...asLines(unparseSectionParts(mdp, b.fields)));
        } else {
          const hidx = Math.round(b.fields.length / 2);
          end.push(...asLines(unparseSectionParts(mdp, b.fields.slice(0, hidx))));
          end.push({ insert: fence + '+right\n' });
          end.push(...asLines(unparseSectionParts(mdp, b.fields.slice(hidx))));
        }
        if (b.accessory) {
          end.push(...unparseBlocks(mdp, fence, [b.accessory], true));
        } else {
          end.push({ insert: fence + '\n' });
        }
        break;
      default:
        end.push(
          { insert: fence + fencesuff + 'json\n' },
          ...asLines([{ insert: JSON.stringify(b, (key, value) => (key === 'block_id' ? undefined : value), 2) }], {
            'code-block': true,
          }),
          { insert: fence + '\n' },
        );
        break;
    }
  }
  return end;
}

export function unparse(blocks: SlackBlock[], fence: string, mdp: Parser, forceJson = false) {
  const end = unparseBlocks(mdp, fence, blocks, false, forceJson);
  const last = end.at(-1);
  if (last?.insert === '\n' && !Object.keys(last.attributes ?? {}).length) {
    end.pop();
  } else if (last?.insert === fence + '\n') {
    end.push({ insert: '\n' });
  }
  return end;
}
