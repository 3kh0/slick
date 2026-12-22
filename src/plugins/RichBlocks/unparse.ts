// Splits ops on "\n", applies the line format to each newline, and ends the last line
function asLines(ops, lineAttrs = {}) {
  const out = []
  const newline = (attrs) => out.push({ insert: "\n", attributes: { ...attrs, ...lineAttrs } })

  for (const op of ops) {
    if (typeof op.insert !== "string") { out.push(op); continue }
    op.insert.split("\n").forEach((text, i) => {
      if (i) newline(op.attributes)
      if (text) out.push({ insert: text, attributes: op.attributes })
    })
  }
  if (out.at(-1)?.insert !== "\n") newline()
  return out
}

// mdp = MrkDwn Parser
function unparseSectionParts(mdp, elements) {
  const mention = (style, id, label = id) =>
    [{ insert: `@${label}`, attributes: { ...style, slackmention: { id, label: `@${label}` } } }];

  return elements.flatMap((el) => {
    switch (el.type) {
      case "mrkdwn": return mdp(el.text.replaceAll("\u200B", ""))
      case "plain_text":
      case "text": return [{ insert: el.text.replaceAll("\u200B", ""), attributes: el.style }];
      case "link": return [{ insert: el.text || el.url, attributes: { ...el.style, link: el.url } }];
      case "user": return mention(el.style, el.user_id);
      case "channel": return mention(el.style, el.channel_id);
      case "usergroup": return mention(el.style, el.usergroup_id);
      case "broadcast": return mention(el.style, `BK${el.range}`, el.range);
      case "emoji": return [{ insert: `:${el.name}:`, attributes: el.style }];

      default: return []
    }
  })
}

function unparseSections(mdp, elements, lineAttrs={}) {
  return elements.flatMap((el) => {
    switch (el.type) {
      case "rich_text_section":
        return asLines(unparseSectionParts(mdp, el.elements), lineAttrs);
      case "rich_text_quote":
        return asLines(unparseSectionParts(mdp, el.elements), {
          ...lineAttrs, blockquote: true, ...(el.border && { border: el.border })
        });
      case "rich_text_preformatted":
        return asLines(
          unparseSectionParts(mdp, el.elements).map(({ insert }) => ({ insert })),
          { ...lineAttrs, "code-block": true }
        );
      case "rich_text_list":
        return unparseSections(mdp, el.elements, { ...lineAttrs, list: el.style,
          ...Object.fromEntries(["indent", "offset", "border"].filter(key => el[key]).map(key => [key, el[key]]))
        });

      default: return []
    }
  })
}

function unparseBlocks(mdp, fence, blocks) {
  const end = []
  for (const b of blocks) {
    switch (b.type) {
      case "rich_text":
        end.push(...unparseSections(mdp, b.elements))
        break
      case "context":
        end.push(
          { insert: fence+'context\n' },
          ...asLines(unparseSectionParts(mdp, b.elements)),
          { insert: fence+'\n' },
        )
        break
      case "container":
        end.push(
          { insert: fence+(b.default_collapsed? 'collapse' : 'expand')+'\n' },
          ...asLines(b.rich_text_title?
              unparseBlocks(mdp, fence+'!', [b.rich_text_title])
              : unparseSectionParts(mdp, [b.title])),
          ...(b.subtitle? [{ insert: fence+'+subtitle\n' },
            ...asLines(unparseSectionParts(mdp, [b.subtitle]))] : []),
          { insert: fence+'+contents\n' },
          ...asLines(unparseBlocks(mdp, fence+'!', b.child_blocks)),
          { insert: fence+'\n' },
        )
        break
      default:
        end.push(
          { insert: fence+'json\n' },
          ...asLines([{ insert: JSON.stringify(b, null, 2) }], { 'code-block': true }),
          { insert: fence+'\n' },
        )
        break
    }
  }
  const last = end.at(-1)
  if (last?.insert === "\n" && !Object.keys(last.attributes ?? {}).length) end.pop()
  return end
}

export function unparse(blocks, fence, mdp) {
  const end = unparseBlocks(mdp, fence, blocks)
  const last = end.at(-1)
  if (last?.insert === fence + "\n") {
    end.push({ insert: "\n" })
  }
  return end
}
