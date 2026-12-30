import type { Quill, getSuggestions } from './parse.ts';
import { GROUP_DESC, descriptions } from './parse.ts';

const POP = 'data-fence-popup';
// Built from Slack's own composer autocomplete classes, so themes and highlights apply.
// This only places it, adds an inset around rows and lines the descriptions up in a column.
export const POPUP_CSS = `
[${POP}].c-texty_autocomplete { position: fixed; z-index: 2147483000; width: 500px; min-width: 0; max-width: calc(100vw - 16px);
  max-height: none; font-size: 15px; }
[${POP}] .c-texty_autocomplete__body { padding: 6px; }
[${POP}] .c-texty_autocomplete__result,
[${POP}] .c-texty_autocomplete__result .c-base_list_entity { border-radius: 6px; }
[${POP}] .c-texty_autocomplete__result .c-base_list_entity { display: grid; grid-template-columns: 88px 1fr;
  column-gap: 12px; align-items: center; width: 100%; padding: 0 10px; }
[${POP}] .c-base_list_entity > * { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
[${POP}] .c-base_list_entity span { font-size: 13px; color: var(--dt_color-content-sec); }
[${POP}] .c-base_list_entity--highlight-dark span { color: inherit; }
:where(.use-slack6-visual-refresh) [${POP}] .c-base_list_entity--highlight-dark span { color: var(--dt_color-content-sec); }
[${POP}] .c-texty_autocomplete__help { display: flex; padding: 0 16px; border-top: 1px solid var(--dt_color-otl-ter);
  border-bottom: 0; flex-wrap: wrap; height: auto; white-space: nowrap; }
[${POP}-count] { margin-left: auto; }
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
    el.className = 'c-texty_autocomplete';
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
  const make = (parent: Element, tag: string, className = '') => {
    const node = parent.appendChild(doc.createElement(tag));
    node.className = className;
    return node;
  };
  const list = make(make(el, 'div', 'c-texty_autocomplete__body'), 'ul', 'c-texty_autocomplete__results');
  list.setAttribute('role', 'listbox');
  items.forEach((item, i) => {
    const row = make(list, 'li', 'c-texty_autocomplete__result');
    row.setAttribute('role', 'option');
    row.style.display =
      (i < mpl && sel < mpl && sel < i) || (i > mx && sel > mx && sel > i) || (i != noti && Math.abs(i - sel) <= hmpl)
        ? ''
        : 'none';
    const entity = make(row, 'div', 'c-base_list_entity');
    // The empty item closes the block: what's typed is the fence itself.
    make(entity, 'strong').textContent = item.includes('+') ? item.substring(item.indexOf('+')) : item || fence;
    const desc = make(entity, 'span');
    desc.textContent = item.startsWith('&') ? GROUP_DESC : descriptions[item];
    row.addEventListener('mousemove', () => {
      if (sel === i) return;
      sel = i;
      highlight();
    });
    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      accept(item);
    });
  });
  highlight();
  const help = make(el, 'div', 'c-texty_autocomplete__help');
  for (const [key, action] of [
    ['↑ ↓', 'to navigate'],
    ['tab', 'to select'],
    ['esc', 'to dismiss'],
  ]) {
    const hint = make(help, 'span', 'c-texty_autocomplete__help_item');
    make(hint, 'strong').textContent = key;
    hint.append(` ${action}`);
  }
  if (items.length > mpl) make(help, 'span').setAttribute(POP + '-count', '');
  const count = help.querySelector(`[${POP}-count]`);
  if (count) count.textContent = `${items.length} options`;
}

function highlight() {
  el?.querySelectorAll('.c-texty_autocomplete__result').forEach((row, i) => {
    row.classList.toggle('c-texty_autocomplete__result--selected', i === sel);
    row.setAttribute('aria-selected', String(i === sel));
    row.firstElementChild!.classList.toggle('c-base_list_entity--highlight-dark', i === sel);
  });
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
