import { type DeltaOp, type SlackMessage, SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import {
  appendLink,
  appendQuote,
  inThread,
  linkLabel,
  pickComposer,
  quoteOps,
  type Syntax,
  type Target,
  writtenQuoteOps,
} from './quote.ts';

type Quill = {
  getContents(): { ops: DeltaOp[] };
  updateContents(delta: { ops: DeltaOp[] }, source: 'user'): void;
  setSelection(index: number, length: number, source: 'user'): void;
  focus(): void;
};
type Composer = { channelId: string; threadTs?: string; quill: Quill; syntax: Syntax };
type ToMrkdwnDelta = (state: unknown, text: string) => { ops: DeltaOp[] };
const ACTION = 'slick_quote_message';
const LABEL = 'Quote message';
const LINK_ACTION = 'slick_link_message';
const LINK_LABEL = 'Add message link';
type Permalink = (state: unknown, message: { channel: string; ts: string; thread_ts?: string }) => string | undefined;

export default class QuoteMessage extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'menu'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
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
            {
              id: LINK_ACTION,
              name: LINK_LABEL,
              icon: 'link',
              onSelect: (event) =>
                void this.link({ channelId, ts, threadTs, container }, event.currentTarget.ownerDocument),
            },
          ]
        : [],
    );
    this.api.menu.addMessageActions(({ channelId, ts, threadTs, messageContainerType: container }) =>
      channelId && ts
        ? [
            { id: ACTION, name: LABEL, onSelect: () => void this.quote({ channelId, ts, threadTs, container }) },
            {
              id: LINK_ACTION,
              name: LINK_LABEL,
              onSelect: () => void this.link({ channelId, ts, threadTs, container }),
            },
          ]
        : [],
    );
  }

  async link(target: Target, doc = this.focused()) {
    try {
      const state = this.api.redux.getStore()?.getState();
      const message: SlackMessage | undefined = state?.messages?.[target.channelId]?.[target.ts];
      const threadTs = target.threadTs ?? message?.thread_ts;
      const url = await this.permalink(state, { channel: target.channelId, ts: target.ts, thread_ts: threadTs });
      if (!this.api.isActive()) return;
      const composer = pickComposer(this.composers(doc), { ...target, threadTs });
      if (!composer) return this.notify('Open the conversation to add a link to this message.');
      const { ops, cursor } = appendLink(
        composer.quill.getContents().ops,
        url,
        composer.syntax,
        this.label(state, target.channelId, message),
      );
      composer.quill.updateContents({ ops }, 'user');
      composer.quill.focus();
      composer.quill.setSelection(cursor, 0, 'user');
    } catch (error) {
      this.log('could not link', error);
      this.notify('Couldn’t get a link to this message.');
    }
  }

  private async permalink(state: unknown, message: Parameters<Permalink>[1]): Promise<string> {
    const local = this.api.getExport<Permalink>(
      (value) => typeof value === 'function' && value.name === 'getPermalinkForMessage',
    )?.(state, message);
    if (local) return local;
    const response: { permalink?: string } | undefined = await this.api.redux.dispatchThunk('apiCall', {
      method: 'chat.getPermalink',
      args: { channel: message.channel, message_ts: message.ts },
    });
    if (!response?.permalink) throw new Error('No message link');
    return response.permalink;
  }

  private label(state: any, channelId: string, message?: SlackMessage) {
    const profile = state?.members?.[String(message?.user ?? '')]?.profile;
    const author = profile?.display_name || profile?.real_name || (message?.username as string | undefined);
    const channel = state?.channels?.[channelId];
    // A DM's channel name means nothing to whoever reads the link.
    return linkLabel(author, channel?.is_im || channel?.is_mpim ? undefined : channel?.name);
  }

  private focused() {
    return [...this.popouts].find((popout) => popout.hasFocus()) ?? document;
  }

  async quote(target: Target, doc = this.focused()) {
    try {
      const state = this.api.redux.getStore()?.getState();
      const message: SlackMessage | undefined = state?.messages?.[target.channelId]?.[target.ts];
      const source = message ? await this.toOps(message, state) : [];
      if (!this.api.isActive()) return;
      if (!quoteOps(source).length) return this.notify('This message has no text to quote.');
      const threadTs = target.threadTs ?? message!.thread_ts;
      const composer = pickComposer(this.composers(doc), { ...target, threadTs });
      if (!composer) return this.notify('Open the conversation to quote this message.');
      const { syntax } = composer;
      const lines = syntax === 'rich' ? quoteOps(source) : writtenQuoteOps(source, syntax);
      const { ops, cursor } = appendQuote(composer.quill.getContents().ops, lines, syntax);
      composer.quill.updateContents({ ops }, 'user');
      composer.quill.focus();
      composer.quill.setSelection(cursor, 0, 'user');
    } catch (error) {
      this.log('could not quote', error);
      this.notify('Couldn’t quote this message.');
    }
  }

  private async toOps(message: SlackMessage, state: unknown): Promise<DeltaOp[]> {
    const blocks = message.blocks as unknown[] | undefined;
    // Slack's converters keep mentions, links, emoji and formatting.
    if (blocks?.length) {
      const args = { blocks, supportNonRichTextBlocks: true };
      const { ops }: { ops: DeltaOp[] } = await this.api.redux.dispatchThunk('convertBlocksToDelta', args);
      // Images, buttons and the like can't be quoted.
      const usable = ops.filter((op) => !op.attributes?.slackopaqueblock && !op.attributes?.slackhorizontalrule);
      if (quoteOps(usable).length) return usable;
    }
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
      let syntax: Syntax = 'rich';
      for (; fiber; fiber = fiber.return) {
        const props = fiber.memoizedProps as {
          channelId?: unknown;
          threadTs?: string;
          sendMessage?: unknown;
          forceMarkdownMode?: boolean;
          useWysiwyg?: boolean;
          isPlainTextModeEnabledPref?: boolean;
        } | null;
        if (props?.forceMarkdownMode) syntax = 'markdown';
        else if (props?.useWysiwyg === false || props?.isPlainTextModeEnabledPref) syntax = 'mrkdwn';
        if (quill && typeof props?.channelId === 'string' && typeof props.sendMessage === 'function')
          return [{ channelId: props.channelId, threadTs: props.threadTs, quill, syntax }];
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
