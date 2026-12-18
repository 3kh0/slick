import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { parseBlocks } from './parse.ts';

export default class RichBlocks extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = meta.requiredAPIs;

  start() {
    this.api.onMessageSendBlocks((blocks) => {
      if (!Array.isArray(blocks)) return blocks;
      const regex = new RegExp(`(?:\n|^)[ \t]*${RegExp.escape(this.config.fence)}[ \t]*(.*)$`, "gm");
      var end = []
      var out = []
      var fenced = ""
      function finish() {
        if (out.length) {
          const spl = fenced.split(/[ \t]+/).filter(Boolean)
          if (spl.length) end.push(...parseBlocks(out, spl))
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
                  const parts = subsubit.text.split(regex)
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
    });
  }
}
