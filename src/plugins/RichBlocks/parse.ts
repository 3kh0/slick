import { toMrkDwn, toPlain } from './mrkdwn.ts';

export const OPTS = { // Also defines order in settings
  context: { nam: "Context blocks" },
  collapse: { nam: "Collapsible blocks" },
  button: { nam: "Button blocks" },
  image: { nam: "Image blocks" },
  card: { nam: "Card blocks" },

  client: { nam: "Client-specific blocks", power: true },
  json: { nam: "Custom JSON blocks", power: true },
}

export const validNames = { // Also defines order in popup
  context: [],
  collapse: ["subtitle", "contents"],
  expand: ["subtitle", "contents"],
  button: ["url", "hover", "style", "whitelist"],
  image: ["url", "title"],
  card: ["title", "subtitle", "image", "subtext"],

  client: ["desktop", "ios", "android"],
  json: []
}
const comb = (keys, val) => Object.fromEntries(keys.map(k => [k, val]));
export const descriptions = {
  "": "Close the fence block",
  "+": "Close the sub-fence block",
  "&": "Another of the last element, in a group",
  context: "Small grey text",
  collapse: "Collapsible section, starts closed",
  expand: "Collapsible section, starts open",
  ...comb(["collapse+subtitle", "expand+subtitle", "card+subtitle"], "Smaller text under the title"),
  ...comb(["collapse+contents", "expand+contents"], "The section's body"),
  button: "A clickable button linking to a url",
  "button+url": "The URL the button will go to",
  "button+hover": "Text on hover if url is not set",
  "button+style": "Change the style to `primary` or `danger` (when has a url)",
  "button+whitelist": "User mentions who are able to see the button. Not private!",
  image: "An image embedded in the middle of your message",
  "image+url": "The url (or slack file id) of the image",
  "image+title": "The title of the image, displayed above",
  card: "Text &/or an image in a bubble layout",
  "card+title": "The title of the card",
  "card+image": "The URL of an image to display",
  "card+subtext": "Text shown below the body",

  client: "Sections only visible on a specific client",
  "client+desktop": "Content that will only appear on desktop",
  "client+ios": "Content that will only appear on IOS",
  "client+android": "Content that will only appear on Android",
  json: "Custom block JSON"
}
export const powerSubBlocks = [
  "button+whitelist"
]
export const groupable = ["card", "button"]


function parseChangeBlocks(blocks, type) {
  const nam = type.toLowerCase()
  switch (nam) {
    case "context":
      return [{ type: "context", elements: [{
        type: "mrkdwn", text: toMrkDwn(blocks['']??[]) || EMPTY
      }]}]
    case "expand":
    case "collapse":
      const subtitle = toMrkDwn(blocks['subtitle'] ?? [])
      return [{ type: "container",
        rich_text_title: { type: "rich_text", elements:
          (blocks['']??[]).filter(item => item.type === "rich_text").flatMap(item => item.elements)
        }, ...(subtitle && { subtitle: { type: "mrkdwn", text: subtitle } }),
        child_blocks: ensureNotEmpty(blocks['contents']??[]),
        is_collapsible: true, default_collapsed: nam == "collapse"
      }]
    case "client":
      var cases = []
      for (const typ of ['desktop', 'ios', 'android']) {
        if (blocks[typ]?.length) cases.push({
          conditions: [{ type: "client", op: "=", value: typ }], blocks: blocks[typ]
        })
      }
      if (!cases.length) cases = [{ conditions: [{ type: "client", op: "=", value: "" }], blocks: blocks['']??[] }]
      return [{ type: "condition", default: blocks['']??[], cases: cases}]
    case "card":
      const card = { type: "card" }

      if (blocks['']?.length) card['body'] = { type: "mrkdwn", text: toMrkDwn(blocks['']) || EMPTY }
      if (blocks['title']) card['title'] = { type: "mrkdwn", text: toMrkDwn(blocks['title']??[]) || EMPTY }
      if (blocks['subtitle']) card['subtitle'] = { type: "mrkdwn", text: toMrkDwn(blocks['subtitle']??[]) || EMPTY }
      if (blocks['image']?.length) card['hero_image'] = { type: "image", image_url: toPlain(blocks['image']??[]), alt_text: "An image" }
      if (!card['body'] && !card['hero_image'] && !card['title'] && !card['actions']) card['body'] = { type: "plain_text", text: EMPTY }

      if (blocks['subtext']) card['subtext'] = { type: "mrkdwn", text: toMrkDwn(blocks['subtext']??[]) || EMPTY }
      return [card]
    case "button":
      const btn = { type: "button",
        text: { type: "plain_text", text: toPlain(blocks['']??[]) || EMPTY },
      }
      if (blocks['url']?.length) btn['url'] = toPlain(blocks['url']??[])
      else {
        btn['disabled'] = true
        const hovertxt = toPlain(blocks['hover']??[])
        if (hovertxt) {
          btn['url'] = "https://example.com" // It needs a url, but it's disabled anyways, so who cares
          btn['disabled_reason'] = { type: "plain_text", text: hovertxt }
        }
      }
      const style = toPlain(blocks['style']??[])
      if (style === "primary" || style === "danger") btn['style'] = style
      const uids = toPlain(blocks['whitelist']??[]).match(/(?<=@)U[A-Z0-9]+/g)
      if (uids?.length) btn['visible_to_user_ids'] = uids
      return [{ type: "actions", elements: [btn] }]
    case "image":
      const url = toPlain(blocks['url']??[])
      const title = toPlain(blocks['title']??[])
      return [{ type: "image",
        "alt_text": toPlain(blocks['']??[]),
        ...(url.startsWith('F')? { slack_file: { url } } : { image_url: url }),
        ...(title? { title: { type: "plain_text", text: title } } : {}),
      }]
    case "json":
      let data;
      try { data = JSON.parse(toPlain(blocks['']??[])) }
      catch { return blocks['']??[] }
      if (Array.isArray(data)) return data
      if (data.blocks) return data.blocks
      return [data]
    default:
      return blocks['']??[]
  }
}

function groupBlocks(group, type) {
  const flat = () => group.flatMap(blocks => parseChangeBlocks(blocks, type))
  switch (type.toLowerCase()) {
    case "card":
      return [{ type: "carousel", elements: flat() }]
    case "button":
      return [{ type: "actions", elements: group.flatMap(blocks => parseChangeBlocks(blocks, type)[0].elements[0]) }]
    default:
      return flat()
  }
}

const EMPTY = "\u200B"
const EMPTY_RICH_TEXT_ELMS = [{ type: "rich_text_section", elements: [{ type: "text", text: EMPTY }] }]
function ensureNotEmpty(blocks) {
  if (!blocks.length) {
    blocks.unshift({ type: "rich_text", elements: EMPTY_RICH_TEXT_ELMS })
  }
  for (const blk of blocks) {
    if (blk.type === "rich_text" && !blk.elements.length) {
      blk.elements = EMPTY_RICH_TEXT_ELMS
    }
  }
  return blocks
}

export function parseSendBlocks(blocks, fenceRe) {
  var end = []
  var buildout = {}
  var out = []
  let group = []
  var fenced = ""
  let key = ''
  function finish(next) {
    var isGroup = false
    if (next === '&') {
      isGroup = groupable.includes(fenced)
      next = isGroup ? fenced : ""
    }
    const isSub = next[0] === '+'
    if (fenced) {
      if (out.length) (buildout[key] ??= []).push(...out)
      if (isSub) key = next.slice(1)
      else {
        group.push(buildout)
        buildout = {}
        key = ''
        if (!isGroup) {
          end.push(...(group.length > 1
            ? groupBlocks(group, fenced)
            : parseChangeBlocks(group[0], fenced)))
          group = []
        }
      }
    } else {
      end.push(...out)
    }
    out = []
    if (!isSub) fenced = next
  }
  for (const it of blocks) {
    if (it.type !== "rich_text") out.push(it)
    else {
      var sub = []
      function subfinish() {
        if (!sub.length) return
        out.push({ type: "rich_text", elements: sub })
        sub = []
      }
      for (const subit of it.elements) {
        if (subit.type !== "rich_text_section") sub.push(subit)
        else {
          var subsub = []
          function subsubfinish() {
            if (!subsub.length) return
            sub.push({ type: "rich_text_section", elements: subsub })
            subsub = []
          }
          var subsubsub = []
          var skip = false
          // skip needs to be reset after this function is called
          function subsubsubfinish() {
            if (!subsubsub.length) return
            const m = !skip && fenceRe.exec(subsubsub.reduce((acc, e) => acc + e.text, ''))
            if (m) {
              // drop the newline before the fence
              const last = subsub.at(-1)
              if (last?.type === "text" && last.text.endsWith("\n")) {
                subsub.pop()
                if (last.text.length > 1) subsub.push({ ...last, text: last.text.slice(0, -1) })
              }
              subsubfinish()
              subfinish()
              finish(m[1].trim().toLowerCase())
            } else {
              subsub.push(...subsubsub)
            }
            subsubsub = []
          }
          for (const subsubit of subit.elements) {
            if (subsubit.type !== "text" || subsubit.style?.code) {
              subsubsubfinish()
              subsub.push(subsubit)
              skip = subsubit.type === "text" && !subsubit.text.endsWith("\n")
            } else {
              for (const text of subsubit.text.split(/(?<=\n)/)) {
                subsubsub.push({ ...subsubit, text })
                if (text.endsWith("\n")) {
                  subsubsubfinish()
                  skip = false
                }
              }
            }
          }
          subsubsubfinish()
          subsubfinish()
        }
      }
      subfinish()
    }
  }
  finish("")
  return ensureNotEmpty(end)
}


export function getSuggestions(quill, fenceRe, available, power) {
  const range = quill.getSelection();
  if (!range || range.length) return null;
  const [line, offset] = quill.getLine(range.index);
  if (!line) return null;

  const lineStart = range.index - offset;
  const f = quill.getFormat(lineStart, 1)
  if (f.list || f.blockquote || f["code-block"] || f.code) return null

  const before = quill.getText(lineStart, offset+1);
  if (!before.endsWith('\n')) return null
  const m = fenceRe.exec(before.substring(0, before.length-1));
  if (!m) return null
  const sofar = m[1].trim().toLowerCase()

  const above = quill.getText(0, lineStart).split("\n").slice(0, -1);
  let fenced = null;
  for (const text of above) {
    const m2 = fenceRe.exec(text);
    if (!m2) continue;
    const nam = m2[1].trim().toLowerCase();
    if (!nam) fenced = null;
    else if (nam !== '&' && nam[0] !== '+') fenced = Object.hasOwn(validNames, nam) ? nam : null;
  }

  var items = []

  const allowed = fenced !== null && available.includes(fenced)
  var subBlocks = (allowed? (validNames[fenced]??[]) : []).map(k => fenced+'+'+k)
  if (!power) subBlocks = subBlocks.filter(k => !powerSubBlocks.includes(k))

  if (!sofar) {
    items = [
      '',
      ...(allowed && groupable.includes(fenced)? ['&'] : []),
      ...(allowed? ['+'] : []),
      ...subBlocks,
      ...Object.keys(validNames).filter(k => available.includes(k))
    ].filter(k => k.startsWith(sofar))
  } else if (sofar.startsWith('&')) {
    if (sofar == '&') items = ['&']
    else items = []
  } else if (sofar.startsWith('+')) {
    if (allowed) {
      if (sofar == '+') items = ['+', ...subBlocks]
      else {
        const sf2 = fenced+sofar
        items = subBlocks.filter(k => k.startsWith(sf2))
      }
    }
  } else {
    items = Object.keys(validNames).filter(k => k.startsWith(sofar) && available.includes(k))
  }

  return { remove: m[1].length, items }
}
