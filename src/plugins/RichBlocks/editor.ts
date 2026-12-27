import { validNames, groupable, mxgroupln } from './parse.ts';

const MARK = 'data-fenced';
export const EDITOR_CSS = `
[${MARK}] { color: rgb(var(--sk_highlight_hover)) !important; font-size: 0.9em !important; }
[${MARK}] *:not(a) { color: inherit !important; }
[${MARK}="error"] { color: var(--sk_error, #e37) !important; }
[${MARK}="title"] { color: rgb(var(--sk_highlight_accent)) !important; }
`;

export function markFences(editor: Element, fenceRe: RegExp) {
  var fenced = '';
  var groupfence = '';
  var groupamnt = 0;
  for (const el of editor.children) {
    var type = fenced ? 'normal' : null;
    const plain = el.tagName === 'P' && (el.firstChild as Element | null)?.tagName !== 'CODE';
    const m = plain ? fenceRe.exec(el.textContent) : null;
    if (m) {
      const nam = m[1].trim().toLowerCase();
      if (nam.startsWith('&')) {
        const nampart = nam.substring(1);
        if (!fenced || !(groupable[groupfence] ?? []).includes(nampart) || groupamnt >= (mxgroupln[groupfence] ?? -1)) {
          type = 'error';
          groupfence = fenced = '';
          groupamnt = 0;
        } else {
          fenced = nampart;
          groupamnt += 1;
          type = 'title';
        }
      } else if (!nam) {
        groupfence = fenced = '';
        groupamnt = 0;
        type = 'title';
      } else if ((nam[0] === '+' && !fenced) || (nam[0] !== '+' && !Object.hasOwn(validNames, nam))) {
        type = 'error';
        groupfence = fenced = '';
        groupamnt = 0;
      } else if (nam[0] === '+') {
        if (nam === '+' || validNames[fenced].includes(nam.substring(1))) {
          type = 'title';
        } else {
          type = 'error';
        }
      } else {
        groupfence = fenced = nam;
        groupamnt = 1;
        type = 'title';
      }
    }
    if (type === null) el.removeAttribute(MARK);
    else if (el.getAttribute(MARK) !== type) el.setAttribute(MARK, type);
  }
}

export function unmarkFences(doc: Document) {
  doc.querySelectorAll(`[${MARK}]`).forEach((el) => el.removeAttribute(MARK));
}
