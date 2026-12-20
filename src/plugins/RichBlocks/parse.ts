import { toMrkDwn } from './mrkdwn.ts';

export const validNames = {
  context: [],
  collapse: ["subtitle", "contents"],
  expand: ["subtitle", "contents"],
}

function parseChangeBlocks(blocks, type) {
  const nam = type.toLowerCase()
  switch (nam) {
    case "context":
      return [{ type: "context", elements: [{
        type: "mrkdwn", text: toMrkDwn(blocks['']??[])
      }]}]
    case "expand":
    case "collapse":
      return [{ type: "container",
        rich_text_title: { type: "rich_text", elements:
          (blocks['']??[]).filter(item => item.type === "rich_text").flatMap(item => item.elements)
        }, child_blocks: blocks['contents']??[],
        is_collapsible: true, default_collapsed: nam == "collapse"
      }]
    default:
      return blocks['']??[]
  }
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
                  finish(parts.shift().trim())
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
  // if (!end.some(it=>it.type === "rich_text" || it.type === "context")) {
  //   end.unshift({ type: "rich_text", elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "\u200B" }] }] })
  // }
  return end
}
