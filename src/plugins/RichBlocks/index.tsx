import type { Quill } from './parse.ts';
import type { SlackBlock } from './mrkdwn.ts';
import { SlickPlugin, type ComponentReplacer } from '$slick';
import { isOn, OptionList, type OptState } from './options.tsx';
import * as meta from './meta.ts';
import { toMrkDwn } from './mrkdwn.ts';
import { unparse } from './unparse.ts';
import { OPTS, parseSendBlocks, getSuggestions } from './parse.ts';
import { EDITOR_CSS, markFences, unmarkFences } from './editor.ts';
import { POPUP_CSS, POPUP_MATCH, popupHide, popupSync, popupHandleKey, setMpl } from './popup.ts';

type Container = Element & { __quill?: Quill };
const EDITOR = '.ql-editor';

export default class RichBlocks extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = meta.requiredAPIs;

  private editors = new Map<Element, { quill: Quill; suggest(): void; off(): void }>();
  private docs = new Set<Document>();
  private raf = new Map<Element, number>();
  private drop = new Set<string>();
  private lastEditor?: WeakRef<Element>;

  private mrkdwnToDelta?: (state: unknown, text: string) => { ops: any[] };

  store!: { get(): OptState; set(v: OptState): void; use(): OptState };

  get fence() {
    return String(this.config.fence ?? '').trim() || ';;;';
  }
  private getFenceRegex() {
    return new RegExp(`(?:\n|^)[ \t]*${RegExp.escape(this.fence)}[ \t]*(.*)(?:\n|$)`, 'i');
  }

  start() {
    this.api
      .waitForExport<any>((e: any) => typeof e === 'function' && e.name === 'convertMrkdwnToDelta')
      .then((fn) => {
        this.mrkdwnToDelta = fn;
      });
    setMpl(this.config.mpl);

    this.api.setStyle(EDITOR_CSS + POPUP_CSS);

    const FeatureIcon = (props: { size?: number | string; style?: React.CSSProperties; name?: string }) => {
      const size = props.size;
      const style = size && size !== 'inherit' ? { ...props.style, '--s': `${size}px` } : props.style;
      const rect = (x: number, y: number, w: number, h: number, rx: number, extra?: React.SVGProps<SVGRectElement>) =>
        React.createElement('rect', { x, y, width: w, height: h, rx, fill: 'currentColor', ...extra });
      return React.createElement(
        'svg',
        {
          xmlns: 'http://www.w3.org/2000/svg',
          viewBox: '0 0 20 20',
          'data-qhr': true,
          'data-qa': props.name,
          'aria-hidden': 'true',
          className: '',
          style,
        },
        rect(2, 4.6, 16, 1.6, 1.1),
        rect(2, 15.2, 16, 1.6, 1.1),
        rect(3, 9.9, 10, 1.4, 0.8, { opacity: 0.55 }),
      );
    };
    const swapIcon: ComponentReplacer = (Original) => (props) =>
      props.name === 'fence' ? React.createElement(FeatureIcon, props) : React.createElement(Original, { ...props });
    this.api.patchComponent<Record<string, any>>('SvgIcon', swapIcon);
    this.api.patchComponent<Record<string, any>>('SvgIconPrimitive', swapIcon);
    this.api.patchComponent<Record<string, any>>(
      'Tooltip',
      (Original) => (props) =>
        props.tip?.props?.format === 'fence'
          ? React.createElement(Original, { ...props, tip: 'Fence' })
          : React.createElement(Original, { ...props }),
    );
    this.api.patchComponent<Record<string, any>>(
      'IconButtonBase',
      (Original) => (props) =>
        props['data-format'] === 'fence'
          ? React.createElement(Original, { ...props, 'aria-label': 'Fence' })
          : React.createElement(Original, { ...props }),
    );
    this.api.patchComponent<Record<string, any>>('TextyStickyFormattingBar', (Original) => (props) => {
      const buttons = React.useMemo(() => props.buttons.toSpliced(3, 0, ['fence']), [props.buttons]);

      const clickfn = () => this.onButtonClicked();
      const onFormatButtonClick = React.useCallback(
        (format: string, event: unknown) => {
          if (format === 'fence') {
            if (!props.isDisabled && !props.activeFormats?.includes('fence')) clickfn();
            return;
          }
          return props.onFormatButtonClick?.(format, event);
        },
        [props.onFormatButtonClick, props.isDisabled, props.activeFormats, clickfn],
      );

      if (!this.config.toolbar) return React.createElement(Original, props);
      return React.createElement(Original, { ...props, buttons, onFormatButtonClick });
    });

    this.api.onMessageSendBlocks((blocks) => {
      if (!Array.isArray(blocks)) return blocks;
      const kept = this.drop.size ? blocks.filter((b) => !b.block_id || !this.drop.has(JSON.stringify(b))) : blocks;
      return parseSendBlocks(kept.length === blocks.length ? blocks : kept, this.getFenceRegex());
    });
    this.api.patchComponent<Record<string, any>>('BaseEditMessage', (Original) => (props) => {
      const ref = React.useRef<HTMLDivElement>(null);
      React.useEffect(() => {
        const { ts, channelId: channel, initialEditOps } = props;
        if (!ts || !channel || !ref.current) return;
        const blocks: SlackBlock[] | undefined = this.api.redux.getRawState()?.messages?.[channel]?.[ts]?.blocks;

        if (!blocks?.some((b) => b.type !== 'rich_text')) return;
        const originals = blocks.filter((b) => b.type !== 'rich_text' && b.block_id).map((b) => JSON.stringify(b));
        const remember = () => originals.forEach((block) => this.drop.add(block));
        const cleanup = () => originals.forEach((block) => this.drop.delete(block));
        if (initialEditOps) {
          if (
            initialEditOps.some(
              (op: { insert?: unknown }) => typeof op.insert === 'string' && this.getFenceRegex().test(op.insert),
            )
          ) {
            remember();
            return cleanup;
          }
          return;
        }
        if (!this.mrkdwnToDelta) return;
        const state = this.api.redux.getRawState();
        const parse = (text: string) => this.mrkdwnToDelta!(state, text).ops;
        const ops = unparse(blocks, this.fence, parse, this.config.advanced && this.config.forceJsonUnparse);
        if (!ops) return;

        let quill: Quill | null;
        const fill = () =>
          queueMicrotask(() => {
            if (!ref.current) return;
            quill?.setContents(ops, 'user');
            remember();
          });

        const check = () => {
          const ed = ref.current!.querySelector(EDITOR);
          quill = ed && this.quillOf(ed);
          if (!quill) return; // Not found
          observer.disconnect(); // Found

          const expectsText = blocks.some(
            (b) => b.type === 'rich_text' && toMrkDwn([b]).replaceAll('\u200B', '').trim(),
          );
          if (quill.getText().trim() || !expectsText) fill();
          else quill.once('text-change', fill);
        };

        const observer = new MutationObserver(check);
        observer.observe(ref.current, { childList: true, subtree: true });
        check(); // In case it already exists

        return () => {
          observer.disconnect();
          quill?.off('text-change', fill);
          cleanup();
        };
      }, []);

      return React.createElement(
        'div',
        { ref, style: { display: 'contents' } },
        React.createElement(Original, { ...props }),
      );
    });

    this.track(document);
    this.api.onDocument((doc) => this.track(doc)); // pop-out windows

    // Add custom settings!
    this.api.storage.get<OptState | undefined>('opts', undefined).then((stored) => {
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
    for (const doc of this.docs) unmarkFences(doc);
    this.docs.clear();
  }

  onSettingsChange() {
    setMpl(this.config.mpl);
    for (const e of this.editors.keys()) this.refresh(e);
  }

  private onButtonClicked() {
    const last = this.lastEditor?.deref();
    let editor = last?.isConnected ? last : null;
    if (!editor) {
      for (const doc of this.docs) {
        editor = doc.activeElement?.closest('.ql-editor') ?? null;
        if (editor) break;
      }
    }
    if (!editor) return this.log('No editor found');
    const quill = this.quillOf(editor);
    if (!quill) return this.log('No composer found');
    const range = quill.getSelection(true);
    if (!range) return;
    let { index, length } = range;

    if (length === 0) {
      const [line, offs] = quill.getLine(index);
      if (offs === 0) {
        quill.insertText(index, this.fence + (line.length() === 1 ? '' : '\n'), 'user');
        quill.setSelection(index + this.fence.length, 0, 'user');
      } else {
        const at = index - offs + line.length();
        quill.insertText(at, this.fence + '\n', 'user');
        quill.setSelection(at + this.fence.length, 0, 'user');
      }
    } else {
      const end = index + length;
      const nlstart = index !== 0 && quill.getText(index - 1, 1) !== '\n';
      const nlmid = quill.getText(end - 1, 1) !== '\n';
      quill.insertText(
        end,
        (nlmid ? '\n' : '') + this.fence + (!nlmid || quill.getText(end, 1) !== '\n' ? '\n' : ''),
        'user',
      );
      quill.insertText(index, (nlstart ? '\n' : '') + this.fence + '\n', 'user');
      quill.setSelection(index + this.fence.length + (nlstart ? 1 : 0), 0, 'user');
    }
  }

  private track(doc: Document) {
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    const opts = { capture: true, signal: this.api.signal };

    doc.addEventListener(
      'focusin',
      (e) => {
        const ed = (e.target as Element | null)?.closest?.(EDITOR);
        if (!ed) return;
        this.lastEditor = new WeakRef(ed);
        this.watch(ed);
        requestAnimationFrame(() => this.editors.get(ed)?.suggest());
      },
      opts,
    );

    doc.addEventListener(
      'focusout',
      (e) => {
        const ed = (e.target as Element | null)?.closest?.(EDITOR);
        if (!ed) return;
        const next = e.relatedTarget as Element | null;
        if (next && ed.contains(next)) return;
        if (next?.closest?.(POPUP_MATCH)) return;
        this.editors.get(ed)?.off();
        this.editors.delete(ed);
      },
      opts,
    );

    doc.addEventListener(
      'keydown',
      (e) => {
        const ed = (e.target as Element | null)?.closest?.(EDITOR);
        if (ed) popupHandleKey(e, ed);
      },
      opts,
    );

    doc.querySelectorAll(EDITOR).forEach((ed) => (ed === doc.activeElement ? this.watch(ed) : this.refresh(ed)));
    doc.defaultView?.addEventListener('pagehide', () => this.docs.delete(doc), opts);
  }

  private quillOf(editor: Element): Quill | null {
    const q = (editor.parentElement as Container)?.__quill ?? editor.closest<Container>('.ql-container')?.__quill;
    return q && typeof q.on === 'function' ? q : null;
  }

  private watch(editor: Element) {
    const quill = this.quillOf(editor);
    if (!quill || this.editors.get(editor)?.quill === quill) return;
    this.editors.get(editor)?.off();

    const suggest = () => {
      if (!editor.contains(editor.ownerDocument.activeElement)) {
        popupHide(editor);
        return;
      }
      if (this.config.showPopup) {
        const state = this.store?.get() ?? {};
        const available = Object.entries(OPTS)
          .filter(([k, o]) => {
            const ref = o.ref ? OPTS[o.ref] : o;
            const key = o.ref ? o.ref : k;
            return (this.config.advanced || !ref.power) && isOn(state, key);
          })
          .map(([k]) => k);
        const suggestions = getSuggestions(quill, this.getFenceRegex(), available, this.config.advanced);
        popupSync(editor, quill, suggestions, this.fence);
      }
    };
    const onChange = () => {
      this.refresh(editor);
      suggest();
    };
    const onSel = (range: unknown) => (range ? suggest() : popupHide(editor));
    quill.on('text-change', onChange);
    quill.on('selection-change', onSel);
    this.editors.set(editor, {
      quill,
      suggest,
      off: () => {
        quill.off('text-change', onChange);
        quill.off('selection-change', onSel);
        cancelAnimationFrame(this.raf.get(editor) ?? 0);
        this.raf.delete(editor);
        popupHide(editor);
      },
    });
    this.refresh(editor);
  }

  private refresh(editor: Element) {
    cancelAnimationFrame(this.raf.get(editor) ?? 0);
    this.raf.set(
      editor,
      requestAnimationFrame(() => {
        this.raf.delete(editor);
        if (editor.isConnected) markFences(editor, this.getFenceRegex());
      }),
    );
  }
}
