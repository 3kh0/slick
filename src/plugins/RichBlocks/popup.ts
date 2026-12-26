import type { Quill, getSuggestions } from './parse.ts';
import { GROUP_DESC, descriptions } from './parse.ts';

const POP = 'data-fence-popup';
export const POPUP_CSS = `
[${POP}] { position: fixed; z-index: 2147483000; min-width: 240px; max-width: 380px; padding: 4px;
  border-radius: 8px; border: 1px solid rgba(128,128,128,.4);
  background: var(--dt_color-bg-primary, Canvas); color: var(--dt_color-content-hgl-1);
  box-shadow: 0 4px 16px rgba(0,0,0,.28); font-size: 13px; line-height: 1.3; }
[${POP}-row] { display: flex; gap: 12px; padding: 6px 8px; border-radius: 6px; cursor: pointer; }
[${POP}-row][data-active], [${POP}-row]:hover { background: var(--dt_color-theme-base-hgl-1); color: var(--dt_color-theme-content-hgl-1); }
[${POP}-row] span { margin-left: auto; opacity: .75; text-align: right; }
[${POP}-tip] { padding: 4px 8px; font-size: 12px; opacity: .65; }
`;
export const POPUP_MATCH = `[${POP}]`;

let el: HTMLElement | null = null;
let items: string[] = [];
let sel = 0;
let curEditor: Element | null = null;
let curQuill: Quill | null = null;
let remove = 0;
let mpl = 7; // Max Popup Lines, set in the settings

export function setMpl(newmpl: number) {
  mpl = newmpl;
}

export function popupHide(editor?: any) {
  if (editor && editor !== curEditor) return;
  el?.remove();
  el = null;
  curEditor = curQuill = null;
  sel = 0;
}

export function popupSync(editor: Element, quill: Quill, s: ReturnType<typeof getSuggestions>) {
  if (!s || !s.items.length) {
    return popupHide();
  }

  const doc = editor.ownerDocument;
  if (!el || el.ownerDocument !== doc) {
    popupHide();
    el = doc.createElement('div');
    el.setAttribute(POP, '');
    el.setAttribute('role', 'listbox');
    doc.body.appendChild(el);
  }
  curEditor = editor;
  curQuill = quill;
  items = s.items;
  sel = Math.min(sel, items.length - 1);
  remove = s.remove;
  render();
  place();
}

function render() {
  if (!el) return;
  const doc = el.ownerDocument;
  el.textContent = '';
  const mx = items.length - mpl - 1;
  const hmpl = Math.floor(mpl / 2);
  const noti = mpl % 2 == 0 ? sel - Math.ceil(mpl / 2) : -1;
  items.forEach((item, i) => {
    const row = doc.createElement('div');
    row.setAttribute(POP + '-row', '');
    row.setAttribute('role', 'option');
    row.style.display =
      (i < mpl && sel < mpl && sel < i) || (i > mx && sel > mx && sel > i) || (i != noti && Math.abs(i - sel) <= hmpl)
        ? ''
        : 'none';
    if (i === sel) row.setAttribute('data-active', '');
    const label = doc.createElement('strong');
    label.textContent = item.includes('+') ? item.substring(item.indexOf('+')) : item;
    const desc = doc.createElement('span');
    desc.textContent = item.startsWith('&') ? GROUP_DESC : descriptions[item];
    row.append(label, desc);
    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      accept(item);
    });
    el!.appendChild(row);
  });
  const tip = doc.createElement('div');
  tip.setAttribute(POP + '-tip', '');
  tip.textContent =
    '↑↓ choose · Tab to insert · Esc to close' + (items.length <= mpl ? '' : ` · ${items.length} total options`);
  el.appendChild(tip);
}
function place() {
  if (!el) return;
  if (!curEditor || !curQuill) return;
  const range = curQuill.getSelection();
  if (!range) return;
  const b = curQuill.getBounds(range.index);
  const host = curEditor.parentElement!.getBoundingClientRect();
  const win = curEditor.ownerDocument.defaultView!;
  const h = el.offsetHeight;
  const above = host.top + b.top - 8;
  el.style.left = `${Math.max(8, Math.min(host.left + b.left, win.innerWidth - el.offsetWidth - 8))}px`;
  el.style.top = `${above >= h ? above - h : host.top + b.bottom + 8}px`;
}

/** Returns true if the popup used the key. */
export function popupHandleKey(e: KeyboardEvent, editor: Element) {
  if (!el || curEditor !== editor || !items.length) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const use = () => {
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  };
  const n = items.length;

  if (e.key === 'Escape') {
    popupHide();
    return use();
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    sel = e.key === 'ArrowDown' ? (sel + 1) % n : sel <= 0 ? n - 1 : sel - 1;
    render();
    return use();
  }
  if (e.key === 'Tab') {
    accept(items[Math.max(0, sel)]);
    return use();
  }
  return false;
}

function accept(item: string) {
  const realit = item.includes('+') ? item.substring(item.indexOf('+')) : item;
  if (!curEditor || !curQuill) return;
  const range = curQuill.getSelection();
  if (!range) return;
  const quill = curQuill;
  const at = range.index - remove;
  if (remove) quill.deleteText(at, remove, 'user');
  quill.insertText(at, realit, 'user');
  quill.setSelection(at + realit.length, 0, 'user');
  popupHide(curEditor);
}
