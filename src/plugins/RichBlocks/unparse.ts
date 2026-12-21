// mdp = MrkDwn Parser
function unparseBlockElements(mdp, elements, lineAttrs={}) {
  const mention = (style, id, label = id) =>
    [{ insert: `@${label}`, attributes: { ...style, slackmention: { id, label: `@${label}` } } }];

  const mx = elements.length-1
  return elements.flatMap((el) => {
    const style = { ...lineAttrs, ...el.style };
    switch (el.type) {
      // Sections
      case "rich_text_section":
        return unparseBlockElements(mdp, el.elements, lineAttrs);

      // Parts of sections
      case "mrkdwn": return mdp(el.text.replaceAll("\u200B", ""))
        .map((e)=>({ insert: e.insert, attributes: { ...lineAttrs, ...e.attributes } }))
      case "plain_text":
      case "text": return [{ insert: el.text.replaceAll("\u200B", ""), attributes: style }];
      case "link": return [{ insert: el.text || el.url, attributes: { ...style, link: el.url } }];
      case "user": return mention(style, el.user_id);
      case "channel": return mention(style, el.channel_id);
      case "usergroup": return mention(style, el.usergroup_id);
      case "broadcast": return mention(style, `BK${el.range}`, el.range);
      case "emoji": return [{ insert: `:${el.name}:`, attributes: style }];

      default: return []
    }
  }).filter(Boolean)
}

export function unparseBlocks(blocks, fence, mdp) {
  const end = []
  for (const b of blocks) {
    switch (b.type) {
      case "rich_text":
        end.push(...unparseBlockElements(mdp, b.elements, {}))
        break
      case "context":
        end.push(
          { insert: fence+'context\n' },
          ...unparseBlockElements(mdp, b.elements),
          { insert: fence+'\n' },
        )
        break
      default:
        end.push(
          { insert: fence+'json\n' },
          { insert: JSON.stringify(b, null, 2)+'\n', attributes: { 'code-block': true } },
          { insert: fence+'\n' },
        )
        break
    }
  }
  return end
}
