import { type DeltaOp, type SlackMessage, SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { appendQuote, inThread, pickComposer, quoteOps, type Target } from './quote.ts';

type Quill = {
  getContents(): { ops: DeltaOp[] };
  updateContents(delta: { ops: DeltaOp[] }, source: 'user'): void;
  setSelection(index: number, length: number, source: 'user'): void;
  focus(): void;
};
type Composer = { channelId: string; threadTs?: string; quill: Quill };
type ToMrkdwnDelta = (state: unknown, text: string) => { ops: DeltaOp[] };
const ACTION = 'slick_quote_message';
const LABEL = 'Quote message';

export default class QuoteMessage extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'menu'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private popouts = new Set<Document>();

  start() {
    this.api.onDocument((doc) => {
      this.popouts.add(doc);
      doc.defaultView?.addEventListener('pagehide', () => this.popouts.delete(doc), { signal: this.api.signal });
    });
    this.api.menu.addToolbarActions(({ channelId, ts, threadTs, messageContainerType: container }) =>
      // Only places with a composer of their own get the button.
      channelId && ts && (container === 'Channel' || inThread(container))
        ? [
            {
              id: ACTION,
              name: LABEL,
              icon: 'quote',
              onSelect: (event) =>
                void this.quote({ channelId, ts, threadTs, container }, event.currentTarget.ownerDocument),
            },
          ]
        : [],
    );
    this.api.menu.addMessageActions(({ channelId, ts, threadTs, messageContainerType: container }) =>
      channelId && ts
        ? [{ id: ACTION, name: LABEL, onSelect: () => void this.quote({ channelId, ts, threadTs, container }) }]
        : [],
    );
  }

  async quote(target: Target, doc = [...this.popouts].find((popout) => popout.hasFocus()) ?? document) {
    try {
      const state = this.api.redux.getStore()?.getState();
      const message: SlackMessage | undefined = state?.messages?.[target.channelId]?.[target.ts];
      const lines = message ? quoteOps(await this.toOps(message, state)) : [];
      if (!this.api.isActive()) return;
      if (!lines.length) return this.notify('This message has no text to quote.');
      const threadTs = target.threadTs ?? message!.thread_ts;
      const composer = pickComposer(this.composers(doc), { ...target, threadTs });
      if (!composer) return this.notify('Open the conversation to quote this message.');
      const { ops, cursor } = appendQuote(composer.quill.getContents().ops, lines);
      composer.quill.updateContents({ ops }, 'user');
      composer.quill.focus();
      composer.quill.setSelection(cursor, 0, 'user');
    } catch (error) {
      this.log('could not quote', error);
      this.notify('Couldn’t quote this message.');
    }
  }

  private async toOps(message: SlackMessage, state: unknown): Promise<DeltaOp[]> {
    const blocks = (message.blocks as { type?: string }[] | undefined)?.filter(({ type }) => type === 'rich_text');
    // Slack's converters keep mentions, links, emoji and formatting.
    if (blocks?.length) return (await this.api.redux.dispatchThunk('convertBlocksToDelta', { blocks })).ops;
    const fromMrkdwn = this.api.getExport<ToMrkdwnDelta>(
      (value) => typeof value === 'function' && value.name === 'convertMrkdwnToDelta',
    );
    const text = typeof message.text === 'string' ? message.text : '';
    return fromMrkdwn && text ? fromMrkdwn(state, text).ops : [{ insert: text }];
  }

  private composers(doc: Document): Composer[] {
    return [...doc.querySelectorAll('.ql-editor[contenteditable="true"]')].flatMap((editor) => {
      const quill = (editor.parentElement as (Element & { __quill?: Quill }) | null)?.__quill;
      // Quill's own nodes have no fiber, so start from the closest one React made.
      let fiber = this.api.getFiberFromNode(editor);
      for (let node = editor.parentElement; !fiber && node; node = node.parentElement)
        fiber = this.api.getFiberFromNode(node);
      for (; fiber; fiber = fiber.return) {
        const props = fiber.memoizedProps as { channelId?: unknown; threadTs?: string; sendMessage?: unknown } | null;
        if (quill && typeof props?.channelId === 'string' && typeof props.sendMessage === 'function')
          return [{ channelId: props.channelId, threadTs: props.threadTs, quill }];
      }
      return [];
    });
  }

  private notify(message: string) {
    const Toast = this.api.getComponent<{ duration: number; children: React.ReactNode }>('Toast');
    if (Toast)
      void this.api.redux
        .dispatchThunk('enqueueToast', { element: <Toast duration={4000}>{message}</Toast> })
        .catch((error) => this.log('could not show a toast', error));
  }
}
