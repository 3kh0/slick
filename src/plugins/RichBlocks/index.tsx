import { SlickPlugin } from '$slick';
import { isOn, OptionList, type OptState } from './options.tsx';
import * as meta from './meta.ts';
import { toMrkDwn } from './mrkdwn.ts';
import { unparse } from './unparse.ts';
import { OPTS, parseSendBlocks, getSuggestions } from './parse.ts';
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
  private drop = new Set<string>();

  private mrkdwnToDelta?: (state: unknown, text: string) => { ops: any[] };

  store!: { get(): OptState; set(v: OptState): void; use(): OptState };

  get fence() { return String(this.config.fence ?? "").trim() || ";;;"; }
  private getFenceRegex() { return new RegExp(`(?:\n|^)[ \t]*${RegExp.escape(this.fence)}[ \t]*(.*)(?:\n|$)`, 'i'); }

  start() {
    this.api.waitForExport<any>((e: any) => typeof e === "function" && e.name === "convertMrkdwnToDelta")
      .then((fn) => { this.mrkdwnToDelta = fn; });
    setMpl(this.config.mpl)

    this.api.setStyle(EDITOR_CSS + POPUP_CSS)
    this.api.onMessageSendBlocks((blocks) => {
      if (!Array.isArray(blocks)) return blocks;
      const kept = blocks.filter((b) => !this.drop.has(b.block_id));
      return parseSendBlocks(kept, this.getFenceRegex());
    });
    this.api.patchComponent("BaseEditMessage", (Original) => (props) => {
      const ref = React.useRef(null);
      React.useEffect(() => {

        const values = [props, props.message, props.item].flatMap((o) => Object.values(o ?? {}));
        const find = (re) => values.find((v) => typeof v === "string" && re.test(v)) as string | undefined;

        const ts = find(/^\d{9,11}\.\d{6}$/);
        const channel = find(/^[CDG][A-Z0-9]{6,}$/);
        const blocks = this.api.redux.getRawState()?.messages?.[channel]?.[ts]?.blocks;

        if (!blocks?.some((b) => b.type !== "rich_text")) return;
        if (!this.mrkdwnToDelta) return;
        const state = this.api.redux.getRawState();
        const parse = (text: string) => this.mrkdwnToDelta!(state, text).ops;
        const ops = unparse(blocks, this.fence, parse, this.config.advanced && this.config.forceJsonUnparse);
        if (!ops) return;

        let quill;
        const fill = () => queueMicrotask(() => {
          quill.setContents(ops, "user");
          blocks.forEach((b) => { if (b.type !== "rich_text" && b.block_id) this.drop.add(b.block_id); });
        });

        const check = () => {
          const ed = ref.current.querySelector(EDITOR);
          quill = ed && this.quillOf(ed);
          if (!quill) return;  // Not found
          observer.disconnect();  // Found

          const expectsText = blocks.some((b) =>
            b.type === "rich_text" && toMrkDwn([b]).replaceAll("\u200B", "").trim()
          );
          if (quill.getText().trim() || !expectsText) fill();
            else quill.once("text-change", fill);
        };

        const observer = new MutationObserver(check);
        observer.observe(ref.current, { childList: true, subtree: true });
        check();  // In case it already exists

        return () => {
          observer.disconnect();
          quill?.off("text-change", fill);
        };
      }, []);

      return React.createElement("div", { ref, style: { display: "contents" } },
        React.createElement(Original, { ...props }));
    });

    this.track(document);
    this.api.onDocument((doc) => this.track(doc)); // pop-out windows

    // Add custom settings!
    this.api.storage.get<OptState | undefined>('opts', undefined).then(stored => {
      if (!this.api.isActive()) return;
      this.store = new this.api.Store<OptState>(stored ?? {});

      this.api.settings.panel(() => (
        <OptionList
          store={this.store}
          getConfig={() => this.config}
          onToggle={(k, value) => {
            const next = { ...this.store.get(), [k]: value };
            this.store.set(next);
            void this.api.storage.set('opts', next);
          }}
        />
      ));
    });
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
      if (this.config.showPopup) {
        const state = this.store.get();
        const available = Object.keys(OPTS).filter(
          (k) => (this.config.advanced || !(OPTS[k].power)) && isOn(state, k),
        );
        popupSync(editor, quill, getSuggestions(quill, this.getFenceRegex(), available, this.config.advanced));
      }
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
      if (editor.isConnected) markFences(editor, this.getFenceRegex());
    }));
  }
}
