import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { parseSendBlocks, getSuggestions } from './parse.ts';
import { EDITOR_CSS, markFences, unmarkFences } from './editor.ts';
import { POPUP_CSS, popupHide, popupSync, popupHandleKey, setMpl } from './popup.ts';

const EDITOR = ".ql-editor";

export default class RichBlocks extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = meta.requiredAPIs;

  private editors = new Map();
  private docs = new Set();
  private raf = new Map<Element, number>();

  get fence() { return String(this.config.fence ?? "").trim() || ";;;"; }
  private getFenceRegex(flags) { return new RegExp(`(?:\n|^)[ \t]*${RegExp.escape(this.fence)}[ \t]*(.*)$`, flags); }

  start() {
    setMpl(this.config.mpl)
    this.api.setStyle(EDITOR_CSS + POPUP_CSS)
    this.api.onMessageSendBlocks((blocks) => {
      if (!Array.isArray(blocks)) return blocks;
      return parseSendBlocks(blocks, this.getFenceRegex('gmi'));
    });

    this.track(document);
    this.api.onDocument((doc) => this.track(doc)); // pop-out windows
  }

  stop() {
    for (const { off } of this.editors.values()) off();
    this.editors.clear();
    for (const id of this.raf.values()) cancelAnimationFrame(id);
    this.raf.clear();
    popupHide();
    for (const doc of this.docs) unmarkFences(doc)
    this.docs.clear();
  }


  onSettingsChange() {
    setMpl(this.config.mpl)
    for (const e of this.editors.keys()) this.refresh(e);
  }

  private track(doc) {
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    const opts = { capture: true, signal: this.api.signal };

    doc.addEventListener("focusin", (e) => {
      const ed = e.target?.closest?.(EDITOR);
      if (ed) this.watch(ed);
      requestAnimationFrame(() => this.editors.get(ed)?.suggest());
    }, opts);

    doc.addEventListener("focusout", (e) => {
      const ed = e.target?.closest?.(EDITOR);
      if (!ed) return;
      const next = e.relatedTarget as Element | null;
      if (next && ed.contains(next)) return;
      if (next?.closest?.(".rb-popup")) return;
      popupHide(ed);
    }, opts);

    doc.addEventListener("keydown", (e) => {
      const ed = e.target?.closest?.(EDITOR);
      if (ed) popupHandleKey(e, ed);
    }, opts);

    doc.querySelectorAll(EDITOR).forEach((ed) => this.watch(ed));
  }

  private quillOf(editor) {
    const q = editor.parentElement?.__quill ?? editor.closest(".ql-container")?.__quill;
    return q && typeof q.on === "function" ? q : null;
  }

  private watch(editor) {
    const quill = this.quillOf(editor);
    if (!quill || this.editors.get(editor)?.quill === quill) return;
    this.editors.get(editor)?.off();

    const suggest = () => {
      if (!editor.contains(editor.ownerDocument.activeElement)) {
        popupHide(editor); return;
      }
      popupSync(editor, quill, getSuggestions(quill, this.getFenceRegex("i")));
    };
    const onChange = () => { this.refresh(editor); suggest(); };
    const onSel = (range) => (range ? suggest() : popupHide(editor));
    quill.on("text-change", onChange);
    quill.on("selection-change", onSel);
    this.editors.set(editor, {
      quill, suggest,
      off: () => {
        quill.off("text-change", onChange);
        quill.off("selection-change", onSel);
        cancelAnimationFrame(this.raf.get(editor) ?? 0);
        this.raf.delete(editor);
        popupHide(editor);
      },
    });
    this.refresh(editor);
  }

  private refresh(editor) {
    cancelAnimationFrame(this.raf.get(editor) ?? 0);
    this.raf.set(editor, requestAnimationFrame(() => {
      this.raf.delete(editor);
      if (editor.isConnected) markFences(editor, this.getFenceRegex("i"));
    }));
  }
}
