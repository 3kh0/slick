import { toMrkDwn } from './mrkdwn.ts';

export const validNames = {
  context: [],
  collapse: ["subtitle", "contents"],
  expand: ["subtitle", "contents"],
  client: ["desktop", "ios", "android"]
}
export const descriptions = {
  "": "Close the fence block",
  context: "Small grey text",
  collapse: "Collapsible section, starts closed",
  expand: "Collapsible section, starts open",
  "+subtitle": "Smaller text under the title",
  "+contents": "The section's body",
  client: "Sections that only appear on a specific client",
  "+desktop": "Content that will only appear on desktop",
  "+ios": "Content that will only appear on IOS",
  "+android": "Content that will only appear on Android",
};


function parseChangeBlocks(blocks, type) {
  const nam = type.toLowerCase()
  switch (nam) {
    case "context":
      return [{ type: "context", elements: [{
        type: "mrkdwn", text: toMrkDwn(blocks['']??[]) || EMPTY
      }]}]
    case "expand":
    case "collapse":
      return [{ type: "container",
        rich_text_title: { type: "rich_text", elements:
          (blocks['']??[]).filter(item => item.type === "rich_text").flatMap(item => item.elements)
        }, subtitle: { type: "mrkdwn", text: toMrkDwn(blocks['subtitle']??[]) || EMPTY },
        child_blocks: ensureNotEmpty(blocks['contents']??[]),
        is_collapsible: true, default_collapsed: nam == "collapse"
      }]
    case "client":
      const cases = []
      for (const typ of ['desktop', 'ios', 'android']) {
        if (blocks[typ]?.length) cases.push({
          conditions: [{ type: "client", op: "=", value: typ }], blocks: blocks[typ]
        })
      }
      return [{ type: "condition", default: blocks['']??[], cases: cases}]
    default:
      return blocks['']??[]
  }
}

const EMPTY = "\u200B"
const EMPTY_RICH_TEXT_ELMS = [{ type: "rich_text_section", elements: [{ type: "text", text: EMPTY }] }]
function ensureNotEmpty(blocks) {
  if (!blocks.length) { // || !blocks.some(it=>it.type === "rich_text" || it.type === "context")) {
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
  var fenced = ""
  let key = ''
  function finish(next) {
    const isSub = next && next[0] === '+'
    if (fenced) {
      if (out.length) (buildout[key] ??= []).push(...out)
      if (isSub) key = next.slice(1)
      else {
        end.push(...parseChangeBlocks(buildout, fenced))
        buildout = {}
        key = ''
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
        if (sub.length) {
          out.push({ type: "rich_text", elements: sub })
          sub = []
        }
      }
      for (const subit of it.elements) {
        if (subit.type !== "rich_text_section") sub.push(subit)
        else {
          var subsub = []
          function subsubfinish() {
            if (subsub.length) {
              sub.push({ type: "rich_text_section", elements: subsub })
              subsub = []
            }
          }
          for (const subsubit of subit.elements) {
            if (subsubit.type !== "text") subsub.push(subsubit)
            else {
              const parts = subsubit.text.split(fenceRe)
              while (parts.length) {
                const txt = parts.shift()
                if (txt) subsub.push({ type: "text", text: txt, style: subsubit.style })
                if (parts.length) {
                  subsubfinish()
                  subfinish()
                  finish(parts.shift().trim().toLowerCase())
                }
              }
            }
          }
          subsubfinish()
        }
      }
      subfinish()
    }
  }
  finish("")
  return ensureNotEmpty(end)
}


export function getSuggestions(quill, fenceRe) {
  const range = quill.getSelection();
  if (!range || range.length) return null;
  const [line, offset] = quill.getLine(range.index);
  if (!line) return null;

  const lineStart = range.index - offset;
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
    else if (nam[0] !== '+') fenced = Object.hasOwn(validNames, nam) ? nam : null;
  }

  const allowed = ['', ...(validNames[fenced] ?? []).map(k => '+'+k),
    ...Object.keys(validNames)]
  return { remove: m[1].length, items: allowed.filter(k => k.startsWith(sofar)) }
}
