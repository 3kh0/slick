import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { parseSendBlocks } from './parse.ts';
import { CSS, markFences } from './editor.ts';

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
  private raf = 0;

  get fence() { return String(this.config.fence ?? "").trim() || ";;;"; }
  private getFenceRegex(flags) { return new RegExp(`(?:\n|^)[ \t]*${RegExp.escape(this.fence)}[ \t]*(.*)$`, flags); }

  start() {
    this.api.setStyle(CSS)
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
    cancelAnimationFrame(this.raf);
    for (const doc of this.docs)
      doc.querySelectorAll("[data-my-fence]").forEach((el) => el.removeAttribute("data-my-fence"));
    this.docs.clear();
  }


  onSettingsChange() { for (const e of this.editors.keys()) this.refresh(e); }

  private track(doc) {
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    const opts = { capture: true, signal: this.api.signal };
    doc.addEventListener("focusin", (e) => {
      const ed = e.target?.closest?.(EDITOR);
      if (ed) this.watch(ed);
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

    const onChange = () => { this.refresh(editor); };
    quill.on("text-change", onChange);
    this.editors.set(editor, {
      quill,
      off: () => { quill.off("text-change", onChange); },
    });
    this.refresh(editor);
  }

  private refresh(editor) {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      if (editor.isConnected) markFences(editor, this.getFenceRegex('i'));
    });
  }
}
