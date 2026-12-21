import type { Delta, SlickAPI, SlackMessage } from '$slick';
import { comboFromEvent } from '../../shared/shortcut.ts';
import { match, resolveKey, type Rule } from './rules.ts';
import { currentView, runActions, type Dispatch, type Origin } from './actions.ts';

const shortcut = Symbol('reply shortcut');
type Options = { [shortcut]?: string; fromKeyboardShortcut?: boolean };
export type InputProps = {
  channelId: string;
  threadTs?: string;
  sendMessage?: (options?: Options) => unknown;
  wasRecentlyOnline?: boolean;
};
type Composer = {
  props: InputProps;
  isSendingDisabled: () => boolean;
  cancelPendingDraftUpdates: () => void;
  sendOrConfirmScheduledSend: (send: NonNullable<InputProps['sendMessage']>, options: Options) => void;
};
type Prepare = {
  channelId: string;
  replyToTs?: string;
  dateScheduled?: number;
  windowId?: string;
  delta?: Delta;
  onSendCommitted?: () => unknown;
  xArgs?: { send_as_user_id?: string };
};
type Result = { ts?: string; file_msg_ts?: string; ok?: boolean; channel?: string; message?: SlackMessage };
type Permalink = (state: unknown, message: SlackMessage) => string;

function composer(api: SlickAPI, editor: Element): Composer | undefined {
  let fiber = api.getFiberFromNode(editor);
  for (let node = editor.parentElement; !fiber && node; node = node.parentElement) fiber = api.getFiberFromNode(node);
  for (; fiber; fiber = fiber.return) {
    const instance = fiber.stateNode;
    if (
      typeof instance?.sendOrConfirmScheduledSend === 'function' &&
      typeof instance.isSendingDisabled === 'function' &&
      typeof instance.cancelPendingDraftUpdates === 'function' &&
      instance.getInputRef?.()?.container?.contains(editor)
    )
      return instance;
  }
}

export function confirmedTs(result: Result | undefined, origin: Origin, me?: string) {
  const ts = result?.ts || result?.file_msg_ts;
  if (!ts || !/^\d+\.\d+$/.test(ts) || ts === origin.threadTs || result?.ok === false) return;
  if (result?.channel && result.channel !== origin.channelId) return;
  const message = result?.message;
  if (
    message?.is_pending ||
    (message?.user && message.user !== me) ||
    (message?.ts && message.ts !== ts) ||
    (message?.thread_ts && message.thread_ts !== origin.threadTs && message.thread_ts !== ts)
  )
    return;
  return ts;
}

export class SendHooks {
  private sendingKey = '';
  private getLink?: Permalink;
  private selections = new WeakMap<() => unknown, Rule>();
  private api: SlickAPI;
  private rules: () => Rule[];
  private mac: boolean;
  private notify: (message: string) => void;

  constructor(api: SlickAPI, rules: () => Rule[], mac: boolean, notify: (message: string) => void) {
    this.api = api;
    this.rules = rules;
    this.mac = mac;
    this.notify = notify;
  }

  send(send: NonNullable<InputProps['sendMessage']>, options?: Options) {
    // Slick's async send checks pass the same options through to the composer.
    const previous = this.sendingKey;
    this.sendingKey = options?.[shortcut] ?? '';
    try {
      return send(options);
    } finally {
      this.sendingKey = previous;
    }
  }

  listen(doc: Document) {
    doc.addEventListener('keydown', this.keydown, { capture: true, signal: this.api.signal });
  }

  private keydown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      (!this.mac && event.getModifierState('AltGraph'))
    )
      return;
    const key = comboFromEvent(event, true);
    if (!key || !this.rules().some((rule) => rule.enabled && resolveKey(rule.key, this.mac) === key)) return;
    const editor = (event.target as Element | null)?.closest?.('.ql-editor[contenteditable="true"]');
    if (!editor) return;
    const input = composer(this.api, editor);
    if (!input) return;
    const { channelId, threadTs, sendMessage, wasRecentlyOnline } = input.props;
    if (
      !channelId ||
      !sendMessage ||
      !match(
        this.rules(),
        { channelId, threadTs, channel: this.api.channels.getCachedChannel(channelId) },
        key,
        this.mac,
        event.key,
      )
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || input.isSendingDisabled()) return;
    if (!wasRecentlyOnline) return this.notify('You’re offline. Your message is still in the composer.');
    input.cancelPendingDraftUpdates();
    input.sendOrConfirmScheduledSend(sendMessage, { fromKeyboardShortcut: true, [shortcut]: key });
  };

  install() {
    const { api } = this;
    api.redux.patchThunk('prepareAndSendMessage', (original) => (args: Prepare, ...rest: unknown[]) => {
      const thunk = original(args, ...rest);
      if (
        !args?.channelId ||
        typeof args.onSendCommitted !== 'function' ||
        args.dateScheduled ||
        typeof thunk !== 'function'
      )
        return thunk;
      const { channelId, replyToTs: threadTs, windowId = 'main', onSendCommitted } = args;
      const origin = { channelId, threadTs, windowId };
      const rule =
        this.selections.get(onSendCommitted) ??
        match(
          this.rules(),
          { ...origin, channel: api.channels.getCachedChannel(channelId) },
          this.sendingKey,
          this.mac,
        );
      if (!rule) return thunk;
      const me = api.members.getCurrentMemberId();
      if (!me || (args.xArgs?.send_as_user_id && args.xArgs.send_as_user_id !== me)) return thunk;
      const text =
        args.delta?.ops
          ?.map((op) => ('insert' in op && typeof op.insert === 'string' && !op.attributes?.code ? op.insert : ' '))
          .join('') ?? '';
      if (text.startsWith('/')) return thunk;
      // Slack reuses this callback when a mention or sharing warning is confirmed.
      this.selections.set(onSendCommitted, rule);
      const wrapped = (dispatch: (action: unknown) => any, ...params: unknown[]) => {
        const state = api.redux.getRawState;
        const view = currentView(state(), origin);
        const url = location.href;
        const tab = state()?.window?.[windowId]?.activeTab;
        const stillHere = () =>
          api.isActive() &&
          location.href === url &&
          state()?.window?.[windowId]?.activeTab === tab &&
          currentView(state(), origin) === view;
        const run: Dispatch = async (name, options) => {
          const creator = await api.redux.waitForThunkCreator(name);
          if (!api.isActive() || me !== api.members.getCurrentMemberId()) return;
          return dispatch(creator(options));
        };
        const result = thunk(dispatch, ...params);
        void Promise.resolve<Result>(result)
          .then(
            (confirmed) => {
              if (!api.isActive() || me !== api.members.getCurrentMemberId()) return;
              const ts = confirmedTs(confirmed, origin, me);
              if (!ts || !this.selections.delete(onSendCommitted)) return;
              const permalink = async () => {
                this.getLink ??= api.getExport<Permalink>(
                  (value) => typeof value === 'function' && value.name === 'getPermalinkForMessage',
                );
                const link = this.getLink?.(state(), { channel: channelId, ts, thread_ts: threadTs });
                if (link) return link;
                const response = await run('apiCall', {
                  method: 'chat.getPermalink',
                  args: { channel: channelId, message_ts: ts },
                });
                if (!response?.permalink) throw new Error('No message link');
                return response.permalink as string;
              };
              return runActions(rule, ts, text, {
                api,
                dispatch: run,
                stillHere,
                notify: this.notify,
                origin,
                permalink,
              });
            },
            () => {},
          )
          .catch(() => this.notify('Couldn’t finish reply actions.'));
        return result;
      };
      return Object.assign(wrapped, thunk);
    });
  }
}
