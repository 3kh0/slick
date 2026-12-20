import { validNames } from './parse.ts'

const MARK = "data-fenced";
export const CSS = `
[${MARK}] { color: rgb(var(--sk_highlight_hover)) !important; font-size: 0.9em !important; }
[${MARK}] *:not(a) { color: inherit !important; }
[${MARK}="error"] { color: var(--sk_error, #e37) !important; }
`;


export function markFences(editor, fenceRe) {
  var fenced = false
  for (const el of editor.children) {
    var type = fenced? "normal" : null
    const m = fenceRe.exec(el.textContent);
    if (m) {
      const nam = m[1].toLowerCase()
      if (!nam) {
        if (!fenced) { type = "error" }
        else { fenced = false }
      } else if (!validNames.includes(nam)) {
        type = "error"
        fenced = false
      } else {
        fenced = true
        type = "normal"
      }
    }
    if (type === null) el.removeAttribute(MARK);
    else if (el.getAttribute(MARK) !== type) el.setAttribute(MARK, type);
  }
}
