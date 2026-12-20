import { toMrkDwn } from './mrkdwn.ts';

export const validNames = [
  "context"
]

function parseChangeBlocks(blocks, type) {
  switch (type[0].toLowerCase()) {
    case "context":
      return [{ type: "context", elements: [{
        type: "mrkdwn", text: toMrkDwn(blocks)
      }]}]
    default:
      return blocks
  }
}

export function parseSendBlocks(blocks, fenceRe) {
  var end = []
  var out = []
  var fenced = ""
  function finish() {
    if (out.length) {
      const spl = fenced.split(/[ \t]+/).filter(Boolean)
      if (spl.length) end.push(...parseChangeBlocks(out, spl))
      else end.push(...out)
      out = []
    }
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
                  finish()
                  fenced = parts.shift()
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
  finish()
  // if (!end.some(it=>it.type === "rich_text" || it.type === "context")) {
  // end.unshift({ type: "rich_text", elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "\u200B" }] }] })
  // }
  return end
}
