import type { Quill, getSuggestions } from './parse.ts';
import { GROUP_DESC, descriptions } from './parse.ts';

const POP = 'data-fence-popup';
// Matches Slack's composer autocomplete, including its newer "visual refresh" highlight.
export const POPUP_CSS = `
[${POP}] { position: fixed; z-index: 2147483000; min-width: 320px; max-width: 480px; padding: 8px 0 0;
  border-radius: 8px; background: var(--dt_color-base-pry, Canvas); color: var(--dt_color-content-pry, CanvasText);
  box-shadow: 0 0 0 1px var(--dt_color-otl-ter, rgba(128,128,128,.4)), 0 4px 12px rgba(0,0,0,.16);
  font-size: 15px; line-height: 20px; }
[${POP}-row] { display: flex; align-items: center; gap: 16px; padding: 4px 16px; cursor: pointer; }
[${POP}-row] strong { flex: none; }
[${POP}-row] span { margin-left: auto; font-size: 13px; color: var(--dt_color-content-sec, GrayText); text-align: right; }
[${POP}-row][data-active] { background: var(--dt_color-base-inv-hgl-1, #1264a3); color: var(--dt_color-constants-white, #fff); }
[${POP}-row][data-active] span { color: inherit; }
:where(.use-slack6-visual-refresh) [${POP}-row][data-active] {
  background: var(--dt_color-surf-pry, rgba(128,128,128,.16)); color: var(--dt_color-content-pry, CanvasText); }
:where(.use-slack6-visual-refresh) [${POP}-row][data-active] span { color: var(--dt_color-content-sec, GrayText); }
[${POP}-tip] { margin-top: 8px; padding: 6px 16px; border-top: 1px solid var(--dt_color-otl-ter, rgba(128,128,128,.4));
  font-size: 12px; color: var(--dt_color-content-sec, GrayText); }
`;
export const POPUP_MATCH = `[${POP}]`;

let el: HTMLElement | null = null;
let items: string[] = [];
let sel = 0;
let curEditor: Element | null = null;
let curQuill: Quill | null = null;
let remove = 0;
let fence = '';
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

export function popupSync(editor: Element, quill: Quill, s: ReturnType<typeof getSuggestions>, fenceText: string) {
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
  fence = fenceText;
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
    // The empty item closes the block: what's typed is the fence itself.
    label.textContent = item.includes('+') ? item.substring(item.indexOf('+')) : item || fence;
    const desc = doc.createElement('span');
    desc.textContent = item.startsWith('&') ? GROUP_DESC : descriptions[item];
    row.append(label, desc);
    row.addEventListener('mousemove', () => {
      if (sel === i) return;
      sel = i;
      for (const each of el!.querySelectorAll(`[${POP}-row]`)) each.toggleAttribute('data-active', each === row);
    });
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
