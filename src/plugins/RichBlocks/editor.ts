import { validNames, groupable } from './parse.ts'

const MARK = "data-fenced";
export const EDITOR_CSS = `
[${MARK}] { color: rgb(var(--sk_highlight_hover)) !important; font-size: 0.9em !important; }
[${MARK}] *:not(a) { color: inherit !important; }
[${MARK}="error"] { color: var(--sk_error, #e37) !important; }
[${MARK}="title"] { color: rgb(var(--sk_highlight_accent)) !important; }
`;


export function markFences(editor, fenceRe) {
  var fenced = null
  for (const el of editor.children) {
    var type = fenced? "normal" : null
    const plain = el.tagName === "P" && el.firstChild?.tagName !== "CODE"
    const m = plain ? fenceRe.exec(el.textContent) : null;
    if (m) {
      const nam = m[1].trim().toLowerCase()
      if (nam === '&') {
        if (!fenced || !groupable.includes(fenced)) type = "error"
        else type = "title"
      } else if (!nam) {
        if (!fenced) { type = "error" }
        else {
          fenced = null
          type = "title"
        }
      } else if ((nam[0] === '+' && !fenced) || (nam[0] !== '+' && !Object.hasOwn(validNames, nam))) {
        type = "error"
        fenced = null
      } else if (nam[0] === '+') {
        if (nam === '+' || validNames[fenced].includes(nam.substring(1))) {
          type = "title"
        } else {
          type = "error"
        }
      } else {
        fenced = nam
        type = "title"
      }
    }
    if (type === null) el.removeAttribute(MARK);
    else if (el.getAttribute(MARK) !== type) el.setAttribute(MARK, type);
  }
}

export function unmarkFences(doc) {
  doc.querySelectorAll(`[${MARK}]`).forEach((el) => el.removeAttribute(MARK));
}
