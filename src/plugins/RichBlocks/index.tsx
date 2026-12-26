import { SlickPlugin } from '$slick';
import { isOn, OptionList, type OptState } from './options.tsx';
import * as meta from './meta.ts';
import { toMrkDwn } from './mrkdwn.ts';
import { unparse } from './unparse.ts';
import { OPTS, parseSendBlocks, getSuggestions } from './parse.ts';
import { EDITOR_CSS, markFences, unmarkFences } from './editor.ts';
import { POPUP_CSS, POPUP_MATCH, popupHide, popupSync, popupHandleKey, setMpl } from './popup.ts';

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
  private lastEditor = null;

  private mrkdwnToDelta?: (state: unknown, text: string) => { ops: any[] };

  store!: { get(): OptState; set(v: OptState): void; use(): OptState };

  get fence() { return String(this.config.fence ?? "").trim() || ";;;"; }
  private getFenceRegex() { return new RegExp(`(?:\n|^)[ \t]*${RegExp.escape(this.fence)}[ \t]*(.*)(?:\n|$)`, 'i'); }

  start() {
    this.api.waitForExport<any>((e: any) => typeof e === "function" && e.name === "convertMrkdwnToDelta")
      .then((fn) => { this.mrkdwnToDelta = fn; });
    setMpl(this.config.mpl)

    this.api.setStyle(EDITOR_CSS + POPUP_CSS)

    const FeatureIcon = (props) => {
      const size = props.size;
      const style = size && size !== "inherit" ? { ...props.style, "--s": `${size}px` } : props.style;
      const rect = (x, y, w, h, rx, props) => React.createElement("rect", { x, y, width: w, height: h, rx, fill: "currentColor", ...props });
      return React.createElement("svg",
        { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 20 20", "data-qhr": true, "data-qa": props.name, "aria-hidden": "true", className: "", style },
        rect(2, 4.6, 16, 1.6, 1.1), rect(2, 15.2, 16, 1.6, 1.1), rect(3, 9.9, 10, 1.4, 0.8, { opacity: 0.55 })
      );
    };
    const swapIcon = (Original) => (props) =>
      props.name === "fence" ? React.createElement(FeatureIcon, props) : React.createElement(Original, { ...props });
    this.api.patchComponent("SvgIcon", swapIcon);
    this.api.patchComponent("SvgIconPrimitive", swapIcon);
    this.api.patchComponent("Tooltip", (Original) => (props) =>
      props.tip?.props?.format === "fence" ? React.createElement(Original, { ...props, tip: "Fence" }) : React.createElement(Original, { ...props })
    );
    this.api.patchComponent("IconButtonBase", (Original) => (props) =>
      props["data-format"] === "fence" ? React.createElement(Original, { ...props, "aria-label": "Fence" }) : React.createElement(Original, { ...props })
    );
    this.api.patchComponent("TextyStickyFormattingBar", (Original) => (props) => {
      const buttons = React.useMemo(() => props.buttons.toSpliced(3, 0, ["fence"]), [props.buttons]);

      const clickfn = ()=>this.onButtonClicked()
      const onFormatButtonClick = React.useCallback(
        (format, meta) => {
          if (format === "fence") {
            if (!props.isDisabled && !props.activeFormats?.includes("fence")) clickfn()
            return;
          }
          return props.onFormatButtonClick?.(format, meta);
        },
        [props.onFormatButtonClick, props.isDisabled, props.activeFormats, clickfn]
      );

      if (!this.config.toolbar) return React.createElement(Original, props)
      return React.createElement(Original, { ...props, buttons, onFormatButtonClick })
    });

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

  private onButtonClicked() {
    let editor = this.lastEditor?.isConnected ? this.lastEditor : null;
    if (!editor) {
      for (const doc of this.docs) {
        editor = doc.activeElement?.closest?.(".ql-editor");
        if (editor) break;
      }
    }
    if (!editor) return this.log("No editor found");
    const quill = this.quillOf(editor);
    if (!quill) return this.log("No composer found");
    const range = quill.getSelection(true);
    if (!range) return;
    let { index, length } = range;

    if (length === 0) {
      const [line, offs] = quill.getLine(index);
      if (offs === 0) {
        quill.insertText(index, this.fence+(line.length() === 1? '' : '\n'), "user")
        quill.setSelection(index+this.fence.length, 0, "user");
      } else {
        const at = index - offs + line.length()
        quill.insertText(at, this.fence+'\n', "user")
        quill.setSelection(at+this.fence.length, 0, "user");
      }
    } else {
      const end = index+length
      const nlstart = index !== 0 && quill.getText(index - 1, 1) !== '\n'
      const nlmid = quill.getText(end - 1, 1) !== '\n'
      quill.insertText(end,
        (nlmid? '\n' : '')+this.fence+(!nlmid || quill.getText(end, 1) !== '\n'? '\n' : ''),
        "user")
      quill.insertText(index,
        (nlstart? '\n' : '')+this.fence+'\n',
        "user")
      quill.setSelection(index+this.fence.length+(nlstart? 1 : 0), 0, "user");
    }
  }

  private track(doc) {
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    const opts = { capture: true, signal: this.api.signal };

    doc.addEventListener("focusin", (e) => {
      const ed = e.target?.closest?.(EDITOR);
      if (!ed) return;
      this.lastEditor = ed;
      this.watch(ed);
      requestAnimationFrame(() => this.editors.get(ed)?.suggest());
    }, opts);

    doc.addEventListener("focusout", (e) => {
      const ed = e.target?.closest?.(EDITOR);
      if (!ed) return;
      const next = e.relatedTarget as Element | null;
      if (next && ed.contains(next)) return;
      if (next?.closest?.(POPUP_MATCH)) return;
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
        const state = this.store?.get() ?? {};
        const available = Object.entries(OPTS).filter(([k, o]) => {
          const ref = o.ref? OPTS[o.ref] : o
          const key = o.ref? o.ref : k
          return (this.config.advanced || !(ref.power)) && isOn(state, key)
        }).map(([k]) => k);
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
