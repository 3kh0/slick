import type { SlickAPI } from '$slick';
import type { WorkspaceAccountSummary } from './session.ts';
import { formatCombo } from './shortcut.ts';
import { AccountAvatar, CheckIcon, isMac, MemberAvatar, memberName, Popover } from './ui.tsx';
import { altCall, formArgs, idsToRemember, routeFor, slackError, type ApiArgs } from './sendAs.ts';
import { accountColor, type AccountPrefs } from './prefs.ts';

type Thunk = (dispatch: unknown, getState: () => any, extra?: unknown) => unknown;
type ThunkCreator = (...args: any[]) => Thunk | unknown;
type ApiResult = Record<string, unknown> & { ok: boolean };

export type Alt = { accountId: string; memberId: string; label?: string };

export type SendAsHost = {
  api: SlickAPI;
  config: () => { restore: string; restoreMinutes: number; liveConnection: boolean; markRead: boolean };
  accounts: () => WorkspaceAccountSummary[];
  useAccounts: () => WorkspaceAccountSummary[];
  memberId: (account: WorkspaceAccountSummary) => string | undefined;
  currentUserId: () => string | null;
  teamId: () => string | null;
  prefs: () => AccountPrefs;
  log: (...args: unknown[]) => void;
  openManage?: () => void;
};

type Membership = { member: boolean; canJoin: boolean; error?: string };
type ReactAsTarget = {
  reactionKey: string;
  name: string;
  at: { x: number; y: number };
  done?: () => void;
  release?: () => void;
};
type Fiber = {
  type?: unknown;
  stateNode?: unknown;
  memoizedProps?: Record<string, unknown> | null;
  return?: Fiber | null;
  child?: Fiber | null;
  sibling?: Fiber | null;
};
type HoverContext = React.Context<{ setHover?: (hover: boolean) => void } | null>;
type ReactRoot = { render: (node: React.ReactNode) => void; unmount: () => void };
type ReactDomClient = { createRoot: (container: Element) => ReactRoot };

// Slack's react-dom/client, recognised by React's "not a DOM container" error (#299).
const isReactDomClient = (exp: any): exp is ReactDomClient =>
  typeof exp?.createRoot === 'function' &&
  (typeof exp.hydrateRoot === 'function' || String(exp.createRoot).includes('formatProdErrorMessage(299)'));
// MessageHover counts setHover(true) holds and keeps the hover bar up while any are held.
const isHoverContext = (exp: any): exp is HoverContext =>
  exp?.$$typeof === Symbol.for('react.context') && exp.displayName === 'HoverContext';
const NO_USERS: string[] = [];
type ComposerInfo = { channelId?: string; threadTs?: string; channelName?: string; isDm?: boolean };

const MEMBERSHIP_TTL = 5 * 60_000;
const COMMAND_WAIT_MS = 3_000;
const JOIN_CONFIRM_MS = 4_000;
const REMEMBER_LIMIT = 500;
const CYCLE_HINT = () => formatCombo('Ctrl+Shift+]', isMac());

function remember<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);
  map.set(key, value);
  if (map.size > REMEMBER_LIMIT) map.delete(map.keys().next().value as K);
}

export class SendAs {
  readonly acting;
  private readonly memberships;
  // Attachment count per mounted composer; switching is locked while any has files.
  private readonly composerFiles;
  private restoreQueued = false;
  private readonly remembered = new Map<string, string>();
  private readonly ephemerals = new Map<string, Record<string, unknown>>();
  private restoreTimer: ReturnType<typeof setTimeout> | undefined;
  private lastChannel: string | undefined;
  // Reactions picked as "You" while acting, as channel:ts:name; each one exempts only its own call.
  private readonly signedInReactions = new Set<string>();
  private readonly composer = React.createContext<ComposerInfo>({});
  private readonly reactionTarget = React.createContext<string | null>(null);
  private readonly reactAs;
  private readonly hoverContext;
  private readonly NoHover: HoverContext = React.createContext<{ setHover?: (hover: boolean) => void } | null>(null);
  private menuRoot: { root: ReactRoot; host: HTMLElement } | null = null;
  private stopped = false;

  constructor(private host: SendAsHost) {
    this.acting = new host.api.Store<string | null>(null);
    this.memberships = new host.api.Store<Record<string, Membership & { at: number }>>({});
    this.composerFiles = new host.api.Store<Record<string, number>>({});
    this.reactAs = new host.api.Store<ReactAsTarget | null>(null);
    this.hoverContext = new host.api.Store<HoverContext | undefined>(undefined);
  }

  uploadsLocked(): boolean {
    return Object.values(this.composerFiles.get()).some((count) => count > 0);
  }

  private setComposerFiles(key: string, count: number | null) {
    const next = { ...this.composerFiles.get() };
    if (count === null) delete next[key];
    else next[key] = count;
    this.composerFiles.set(next);
    if (this.restoreQueued && !this.uploadsLocked()) {
      this.restoreQueued = false;
      this.setActing(null);
    }
  }

  private get api() {
    return this.host.api;
  }

  // The host learns the user id after the composer first renders; Slack's own state has it from boot.
  private me(): string | null {
    const fromState = this.api.redux.getRawState()?.bootData?.user_id;
    return this.host.currentUserId() ?? (typeof fromState === 'string' ? fromState : null);
  }

  alts(): Map<string, string> {
    const current = this.me();
    const map = new Map<string, string>();
    for (const account of this.host.accounts()) {
      const member = this.host.memberId(account);
      if (member && member !== current) map.set(member, account.userId);
    }
    return map;
  }

  private signedInAccountId(): string | undefined {
    const me = this.me();
    return this.host.accounts().find((account) => this.host.memberId(account) === me)?.userId;
  }

  altList(): Alt[] {
    const current = this.me();
    return this.host.accounts().flatMap((account) => {
      const memberId = this.host.memberId(account);
      return memberId && memberId !== current ? [{ accountId: account.userId, memberId, label: account.label }] : [];
    });
  }

  actingAlt(): Alt | null {
    const id = this.acting.get();
    return id ? (this.altList().find((alt) => alt.accountId === id) ?? null) : null;
  }

  // Attachments belong to whoever uploaded them, so switching waits until they're sent or removed.
  setActing(accountId: string | null, force = false): boolean {
    const previous = this.acting.get();
    const next = accountId && this.altList().some((alt) => alt.accountId === accountId) ? accountId : null;
    if (previous === next) return true;
    if (!force && this.uploadsLocked()) {
      if (next === null) this.restoreQueued = true;
      return false;
    }
    this.restoreQueued = false;
    this.acting.set(next);
    if (previous) void this.api.main.call('liveClose', previous).catch(() => {});
    this.armRestoreTimer();
    this.applyColor();
    this.api.redux.refresh();
    return true;
  }

  cycle(step: 1 | -1) {
    const order: (string | null)[] = [null, ...this.altList().map((alt) => alt.accountId)];
    if (order.length < 2) return;
    const index = order.indexOf(this.acting.get());
    this.switchByKey(order[(index + step + order.length) % order.length] ?? null);
  }

  // Shortcuts skip the menu's hints, so landing outside the channel gets a toast, or no switch at all.
  switchByKey(accountId: string | null) {
    const alt = accountId ? this.altList().find((entry) => entry.accountId === accountId) : null;
    const channelId = this.api.channels.getCurrentChannelId();
    if (!alt || !channelId) {
      this.setActing(accountId);
      return;
    }
    const Toast = this.api.getComponent<{ duration?: number; children?: React.ReactNode }>('Toast');
    const outside = () => {
      const membership = this.membership(alt.accountId, channelId);
      return !!membership && isOutside(membership);
    };
    if (!Toast) {
      void this.checkMembership(alt.accountId, channelId).then(() => {
        if (!outside()) this.setActing(accountId);
      });
      return;
    }
    if (!this.setActing(accountId)) return;
    void this.checkMembership(alt.accountId, channelId).then(() => {
      if (this.acting.get() !== alt.accountId || !outside()) return;
      const member = this.api.members.getCachedMember(alt.memberId);
      const name = memberName(member) || alt.label || 'That account';
      const channel = this.api.redux.getRawState()?.channels?.[channelId];
      const text = this.membership(alt.accountId, channelId)?.canJoin
        ? `${name} isn't in ${channel?.name ? `#${channel.name}` : 'this channel'}. Join from the Send as menu.`
        : `${name} isn't in this conversation, so it can't send here.`;
      void this.api.redux
        .dispatchThunk('enqueueToast', { element: <Toast duration={5000}>{text}</Toast> })
        .catch((error: unknown) => this.host.log('Could not show the toast', error));
    });
  }

  revalidate() {
    if (this.acting.get() && !this.actingAlt()) this.setActing(null, true);
    this.applyColor();
  }

  async callAs(accountId: string, method: string, args: ApiArgs): Promise<ApiResult> {
    const teamId = this.host.teamId();
    if (!teamId) throw new Error('No workspace');
    return this.api.main.call<ApiResult>('callAs', accountId, teamId, method, formArgs(args));
  }

  install() {
    this.patchApiCall();
    this.patchSend();
    this.patchTyping();
    this.patchEditDelete();
    this.patchReactions();
    this.patchComposer();
    this.installKeys();
    this.installLive();
    this.installRestore();
    this.applyColor();
    this.api.setStyle(CSS, 'send-as');
    // After Slick's own patch bookkeeping, which runs in a microtask.
    setTimeout(() => this.rerenderComposers());
  }

  // Composers on screen only gain or lose the picker when Slack renders them again, so nudge them.
  private rerenderComposers() {
    for (const input of document.querySelectorAll('[data-qa=message_input]')) {
      let fiber: Fiber | null | undefined = this.api.getFiberFromNode(input);
      let inside = false;
      for (let hops = 0; fiber && hops < 80; hops++, fiber = fiber.return) {
        const updater = fiber.stateNode as { forceUpdate?: () => void } | null;
        if (typeof updater?.forceUpdate !== 'function') continue;
        const type = fiber.type as { displayName?: string; name?: string } | null;
        if ((type?.displayName ?? type?.name) === 'MessageInput') inside = true;
        else if (inside) {
          // The same poison Slick's patchComponent uses, so memoized children can't bail out.
          const stack = [fiber.child];
          while (stack.length) {
            const node = stack.pop();
            if (!node) continue;
            if (node.memoizedProps && typeof node.memoizedProps === 'object')
              node.memoizedProps = { ...node.memoizedProps, __slickPoison: 1 };
            stack.push(node.sibling, node.child);
          }
          updater.forceUpdate();
          break;
        }
      }
    }
  }

  stop() {
    this.stopped = true;
    this.closeReactAs();
    this.menuRoot?.root.unmount();
    this.menuRoot?.host.remove();
    this.menuRoot = null;
    clearTimeout(this.restoreTimer);
    // The main half closes its own connections when the whole plugin stops.
    if (!this.api.signal.aborted) void this.api.main.call('liveClose').catch(() => {});
    setTimeout(() => this.rerenderComposers());
  }

  private patchApiCall() {
    this.api.redux.patchThunk('apiCall', (original: ThunkCreator) => (options: any, ...rest: unknown[]) => {
      const method = options?.method;
      const args = options?.args as ApiArgs | undefined;
      if (typeof method !== 'string' || !args) return original(options, ...rest);
      const accountId = routeFor(method, args, {
        acting: this.consumeSignedInReaction(method, args) ? null : (this.actingAlt()?.accountId ?? null),
        alts: this.alts(),
        authorOf: (channel, ts) => this.authorOf(channel, ts),
        remembered: (id) => this.remembered.get(id),
      });
      if (!accountId) {
        if (method === 'conversations.mark' || method === 'subscriptions.thread.mark') this.mirrorMark(method, args);
        if (typeof args.send_as_user_id === 'string') {
          const clean = { ...args };
          delete clean.send_as_user_id;
          return original({ ...options, args: clean }, ...rest);
        }
        return original(options, ...rest);
      }
      return async () => {
        if (method === 'chat.command') await this.ensureLive(accountId, COMMAND_WAIT_MS);
        // Never retried as the signed-in account: a failure stays a failure, with the text kept.
        const call = altCall(method, args, (id) => this.remembered.get(id));
        const result = await this.callAs(accountId, call.method, call.args).catch((error: unknown): ApiResult => ({
          ok: false,
          error: error instanceof Error ? error.message : 'request_failed',
        }));
        if (!result.ok) {
          this.host.log(`${method} as another account failed`, result.error);
          throw slackError(method, args, result);
        }
        for (const id of idsToRemember(call.method, call.args, result)) remember(this.remembered, id, accountId);
        if (call.signedInDraft) this.deleteSignedInDraft(call.signedInDraft);
        if (method === 'chat.postMessage' || method === 'files.completeUpload') this.followThread(args, result);
        if (method === 'chat.postMessage' || method === 'chat.command') this.afterSend();
        return { ...result, args, method };
      };
    });
  }

  private consumeSignedInReaction(method: string, args: ApiArgs): boolean {
    if (method !== 'reactions.add' && method !== 'reactions.remove') return false;
    return this.signedInReactions.delete(`${args.channel}:${args.timestamp}:${args.name}`);
  }

  private mirrorMark(method: string, args: ApiArgs) {
    const alt = this.actingAlt();
    const channel = args.channel;
    if (!alt || !this.host.config().markRead || typeof channel !== 'string' || typeof args.ts !== 'string') return;
    if (this.membership(alt.accountId, channel)?.member === false) return;
    const mark = { channel, ts: args.ts, ...(typeof args.thread_ts === 'string' && { thread_ts: args.thread_ts }) };
    void this.callAs(alt.accountId, method, mark).then(
      (result) => !result.ok && this.host.log(`${method} as another account failed`, result.error),
      (error: unknown) => this.host.log(`${method} as another account failed`, error),
    );
  }

  // The alt can't clear the signed-in account's draft, so it would linger in Drafts and on other devices.
  private deleteSignedInDraft(draftId: string) {
    void this.api.redux
      .dispatchThunk('apiCall', {
        method: 'drafts.delete',
        args: { draft_id: draftId, client_last_updated_ts: (Date.now() / 1000).toFixed(6) },
      })
      .catch((error: unknown) => this.host.log('Could not delete the draft after sending', error));
  }

  // Replying as you would follow the thread; replying as the alt shouldn't make you miss the answers.
  private followThread(args: ApiArgs, result: ApiResult) {
    const channelId = args.channel ?? args.channel_id;
    const threadTs = args.thread_ts;
    if (typeof channelId !== 'string' || typeof threadTs !== 'string' || !threadTs) return;
    void this.api.redux
      .dispatchThunk('subscribeToThread', {
        channelId,
        threadTs,
        lastRead: typeof result.ts === 'string' ? result.ts : threadTs,
        reason: 'slick-send-as',
      })
      .catch((error: unknown) => this.host.log('Could not follow the thread', error));
  }

  private authorOf(channel: string, ts: string): string | undefined {
    const message = this.api.redux.getRawState()?.messages?.[channel]?.[ts];
    return typeof message?.user === 'string' ? message.user : undefined;
  }

  // Slack draws the pending copy with xArgs.send_as_user_id, so it never flips from you to the alt.
  private patchSend() {
    this.api.redux.patchThunk('sendMessage', (original: ThunkCreator) => (args: any, ...rest: unknown[]) => {
      const alt = this.actingAlt();
      if (!alt || !args || typeof args !== 'object' || args.xArgs?.send_as_user_id) return original(args, ...rest);
      return original({ ...args, xArgs: { ...args.xArgs, send_as_user_id: alt.memberId } }, ...rest);
    });
  }

  private patchTyping() {
    for (const name of ['currentUserStartedTyping', 'currentUserEndedTyping']) {
      this.api.redux.patchThunk(name, (original: ThunkCreator) => (args: any, ...rest: unknown[]) => {
        const alt = this.actingAlt();
        if (!alt) return original(args, ...rest);
        if (name === 'currentUserStartedTyping' && typeof args?.channelId === 'string')
          void this.sendTyping(alt.accountId, args.channelId, args.threadTs);
        return () => undefined;
      });
    }
    // Your own typing, echoed back from the account you're sending as.
    this.api.redux.patchThunk('membersStartedTyping', (original: ThunkCreator) => (args: any, ...rest: unknown[]) => {
      const alt = this.actingAlt();
      if (!alt || !Array.isArray(args?.memberIds) || !args.memberIds.includes(alt.memberId))
        return original(args, ...rest);
      const memberIds = args.memberIds.filter((id: unknown) => id !== alt.memberId);
      return memberIds.length ? original({ ...args, memberIds }, ...rest) : () => undefined;
    });
  }

  private patchEditDelete() {
    this.api.patchExport('canEditMessage', (original) => (state, userId, message, ...rest) => {
      const author = message?.user;
      if (typeof author === 'string' && author !== userId && this.alts().has(author))
        return original(state, author, message, ...rest);
      return original(state, userId, message, ...rest);
    });
    this.api.patchExport('canDeleteMessageHelper', (original) => (state, options, ...rest) => {
      const author = options?.message?.user;
      const current = this.me();
      if (current && typeof author === 'string' && author !== current && this.alts().has(author))
        return original(state, { ...options, message: { ...options.message, user: current } }, ...rest);
      return original(state, options, ...rest);
    });
  }

  private reactionUsers(key: string, name: string, state = this.api.redux.getRawState()): string[] {
    const list = state?.reactions?.[key];
    const entry = Array.isArray(list) ? list.find((reaction: { name?: string }) => reaction?.name === name) : null;
    return Array.isArray(entry?.users) ? entry.users : NO_USERS;
  }

  async toggleReaction(accountId: string | null, key: string, name: string) {
    if (!accountId) {
      const [, ts, channel] = key.split('-');
      const marker = `${channel}:${ts}:${name}`;
      this.signedInReactions.add(marker);
      try {
        await this.api.redux.dispatchThunk('changeReactionFromUserAction', { key, name });
      } finally {
        this.signedInReactions.delete(marker);
      }
      return;
    }
    const alt = this.altList().find((entry) => entry.accountId === accountId);
    const [type, ts, channel] = key.split('-');
    if (!alt || type !== 'message' || !ts || !channel) return;
    const reacted = this.reactionUsers(key, name).includes(alt.memberId);
    const local = { key, name, userId: alt.memberId, fromUserAction: true };
    await this.api.redux.dispatchThunk(reacted ? 'removeReaction' : 'addReaction', local);
    const result = await this.callAs(accountId, reacted ? 'reactions.remove' : 'reactions.add', {
      channel,
      timestamp: ts,
      name,
    }).catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : 'failed' }));
    if (!result.ok && result.error !== 'already_reacted' && result.error !== 'no_reaction') {
      await this.api.redux.dispatchThunk(reacted ? 'addReaction' : 'removeReaction', local);
      this.host.log('Reaction as another account failed', result.error);
    }
  }

  private patchReactions() {
    this.api.redux.patchThunk(
      'changeReactionFromUserAction',
      (original: ThunkCreator) =>
        (args: any = {}, ...rest: unknown[]) => {
          const [, ts, channel] = typeof args.key === 'string' ? args.key.split('-') : [];
          const alt = this.signedInReactions.has(`${channel}:${ts}:${args.name}`) ? null : this.actingAlt();
          if (!alt || typeof args.key !== 'string' || typeof args.name !== 'string') return original(args, ...rest);
          return () => this.toggleReaction(alt.accountId, args.key, args.name);
        },
    );

    const Trigger = this.makeReactAsTrigger();
    for (const name of ['ReactionBar', 'Reaction']) {
      this.api.patchComponent<{ currentUser?: string; reactionKey?: string; name?: string }>(
        name,
        (Original) => (props) => {
          const acting = this.acting.use();
          const alt = acting ? this.actingAlt() : null;
          const patched = alt ? <Original {...props} currentUser={alt.memberId} /> : <Original {...props} />;
          if (name !== 'Reaction' || !props.reactionKey || !props.name) return patched;
          return (
            <Trigger reactionKey={props.reactionKey} name={props.name}>
              {patched}
            </Trigger>
          );
        },
      );
    }

    // Quick reactions in the hover bar.
    void this.api.waitForExport<HoverContext>(isHoverContext).then((context) => this.hoverContext.set(context));
    this.api.patchComponent<{ reactionKey?: string }>('BaseMessageActionsContainer', (Original) => (props) => (
      <this.reactionTarget.Provider value={props.reactionKey ?? null}>
        <Original {...props} />
      </this.reactionTarget.Provider>
    ));
    this.api.patchComponent<{ emoji?: unknown }>('MessageActionButton', (Original) => (props) => {
      const reactionKey = React.useContext(this.reactionTarget);
      if (!reactionKey || typeof props.emoji !== 'string') return <Original {...props} />;
      return (
        <Trigger reactionKey={reactionKey} name={props.emoji} holdHover>
          <Original {...props} />
        </Trigger>
      );
    });

    // The reaction emoji picker.
    this.api.patchComponent<{ ts?: string; channelId?: string }>('EmojiPickerPopover', (Original) => (props) => (
      <this.reactionTarget.Provider
        value={props.ts && props.channelId ? `message-${props.ts}-${props.channelId}` : null}
      >
        <Original {...props} />
      </this.reactionTarget.Provider>
    ));
    this.api.patchComponent<{ emoji?: unknown; isMultiSkintoneCapable?: boolean }>(
      'EmojiListEmojiButton',
      (Original) => (props) => {
        const reactionKey = React.useContext(this.reactionTarget);
        if (!reactionKey || typeof props.emoji !== 'string') return <Original {...props} />;
        const tone = this.api.redux.getRawState()?.prefs?.user?.preferred_skin_tone;
        const name =
          props.isMultiSkintoneCapable && tone && tone !== '1' ? `${props.emoji}::skin-tone-${tone}` : props.emoji;
        return (
          <Trigger reactionKey={reactionKey} name={name} closePicker>
            <Original {...props} />
          </Trigger>
        );
      },
    );
  }

  private makeReactAsTrigger() {
    return ({
      reactionKey,
      name,
      closePicker,
      holdHover,
      children,
    }: {
      reactionKey: string;
      name: string;
      closePicker?: boolean;
      holdHover?: boolean;
      children: React.ReactNode;
    }) => {
      const setHover = React.useContext(this.hoverContext.use() ?? this.NoHover)?.setHover;
      return (
        <span
          style={{ display: 'contents' }}
          onContextMenu={(event) => {
            if (!this.altList().length) return;
            event.preventDefault();
            event.stopPropagation();
            const picker = closePicker ? (event.target as Element).closest('.p-emoji_picker') : null;
            const hold = holdHover ? setHover : undefined;
            hold?.(true);
            this.openReactAs({
              reactionKey,
              name,
              at: { x: event.clientX, y: event.clientY },
              done: picker
                ? () =>
                    picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
                : undefined,
              release: hold && (() => hold(false)),
            });
          }}
        >
          {children}
        </span>
      );
    };
  }

  // The menu lives in its own root so it outlasts the hover bar or picker that opened it.
  private openReactAs(target: ReactAsTarget) {
    this.reactAs.get()?.release?.();
    this.reactAs.set(target);
    if (this.menuRoot) return;
    void this.api.waitForExport<ReactDomClient>(isReactDomClient).then((dom) => {
      if (this.stopped || this.menuRoot) return;
      const host = document.createElement('div');
      host.className = 'slick-actas-host';
      document.body.append(host);
      const root = dom.createRoot(host);
      root.render(<this.ReactAsMenu />);
      this.menuRoot = { root, host };
    });
  }

  private closeReactAs() {
    this.reactAs.get()?.release?.();
    this.reactAs.set(null);
  }

  private readonly ReactAsMenu = () => {
    const target = this.reactAs.use();
    if (!target) return null;
    const close = () => this.closeReactAs();
    const { reactionKey, name } = target;
    return (
      <Popover
        key={`${reactionKey}:${name}:${target.at.x}:${target.at.y}`}
        at={target.at}
        onClose={close}
        label={`React with :${name}: as`}
      >
        <div className="slick-actas-heading">
          React with :{name}: as
          <kbd className="slick-actas-kbd" title="Hold Shift to pick more than one">
            ⇧
          </kbd>
        </div>
        <this.ReactAsRow alt={null} target={target} close={close} />
        {this.altList().map((alt) => (
          <this.ReactAsRow key={alt.accountId} alt={alt} target={target} close={close} />
        ))}
      </Popover>
    );
  };

  private readonly ReactAsRow = ({
    alt,
    target,
    close,
  }: {
    alt: Alt | null;
    target: ReactAsTarget;
    close: () => void;
  }) => {
    const memberId = alt?.memberId ?? this.me() ?? '';
    const member = this.api.members.useMember(memberId);
    const users =
      this.api.redux.useReduxState((state) => this.reactionUsers(target.reactionKey, target.name, state)) ?? NO_USERS;
    const label = memberName(member) || alt?.label || 'You';
    const reacted = users.includes(memberId);
    return (
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={reacted}
        className="slick-actas-row"
        onClick={(event) => {
          if (!event.shiftKey) {
            close();
            // After the menu unmounts, or its Escape handler swallows the picker's.
            if (target.done) setTimeout(target.done);
          }
          void this.toggleReaction(alt?.accountId ?? null, target.reactionKey, target.name);
        }}
      >
        <AccountAvatar
          url={member?.profile?.image_48}
          color={alt ? accountColor(this.host.prefs(), alt.accountId, this.altList()) : undefined}
        />
        <span className="slick-actas-row__name">{label}</span>
        {reacted && <CheckIcon />}
      </button>
    );
  };

  private patchComposer() {
    this.api.patchComponent<{
      channelId?: string;
      threadTs?: string;
      placeholder?: React.ReactNode;
      className?: string;
      channelDisplayName?: string;
      isImOrMpim?: boolean;
      isSendingDisabled?: boolean;
      pendingFileIds?: unknown;
      draftComposerFiles?: unknown;
    }>('MessageInput', (Original) => (props) => {
      const acting = this.acting.use();
      this.memberships.use();
      const alt = acting ? this.actingAlt() : null;
      const member = this.api.members.useMember(alt?.memberId ?? '');
      const key = React.useId();
      const files = countOf(props.pendingFileIds) + countOf(props.draftComposerFiles);
      React.useEffect(() => this.setComposerFiles(key, files), [key, files]);
      React.useEffect(() => () => this.setComposerFiles(key, null), [key]);
      React.useEffect(() => {
        if (alt && props.channelId) void this.checkMembership(alt.accountId, props.channelId);
      }, [alt?.accountId, props.channelId]);
      const info = React.useMemo<ComposerInfo>(
        () => ({
          channelId: props.channelId,
          threadTs: props.threadTs,
          channelName: props.channelDisplayName,
          isDm: props.isImOrMpim,
        }),
        [props.channelId, props.threadTs, props.channelDisplayName, props.isImOrMpim],
      );
      if (!alt)
        return (
          <this.composer.Provider value={info}>
            <Original {...props} />
          </this.composer.Provider>
        );
      const name = memberName(member) || alt.label || 'another account';
      const membership = props.channelId ? this.membership(alt.accountId, props.channelId) : undefined;
      const outside = !!membership && isOutside(membership);
      const placeholder = !outside ? (
        <>
          {props.placeholder ?? (props.threadTs ? 'Reply' : 'Message')} as {name}
        </>
      ) : membership.canJoin ? (
        `${name} isn't in this channel. Join from the account menu to send`
      ) : (
        `${name} isn't in this conversation. Switch accounts to send`
      );
      return (
        <this.composer.Provider value={info}>
          <Original
            {...props}
            placeholder={placeholder}
            isSendingDisabled={props.isSendingDisabled || outside}
            className={`${props.className ?? ''} slick-actas`.trim()}
          />
        </this.composer.Provider>
      );
    });

    const Picker = this.makePicker();
    this.api.patchComponent('SendButton', (Original) => (props) => {
      this.host.useAccounts();
      if (!this.altList().length) return <Original {...props} />;
      return (
        <>
          <Picker />
          <Original {...props} />
        </>
      );
    });
  }

  membership(accountId: string, channelId: string): Membership | undefined {
    const entry = this.memberships.get()[`${this.host.teamId()}:${accountId}:${channelId}`];
    return entry && Date.now() - entry.at < MEMBERSHIP_TTL ? entry : undefined;
  }

  async checkMembership(accountId: string, channelId: string, force = false) {
    if (!force && this.membership(accountId, channelId)) return;
    const teamId = this.host.teamId();
    let value: Membership;
    try {
      const result = await this.callAs(accountId, 'conversations.info', { channel: channelId });
      const channel = result.channel as
        | { is_member?: boolean; is_private?: boolean; is_im?: boolean; is_mpim?: boolean; is_archived?: boolean }
        | undefined;
      value = result.ok
        ? {
            member: !!channel?.is_member || !!channel?.is_im,
            canJoin:
              !channel?.is_member &&
              !channel?.is_private &&
              !channel?.is_im &&
              !channel?.is_mpim &&
              !channel?.is_archived,
          }
        : { member: false, canJoin: false, error: String(result.error ?? 'not_in_channel') };
    } catch (error) {
      value = { member: false, canJoin: false, error: error instanceof Error ? error.message : 'failed' };
    }
    const key = `${teamId}:${accountId}:${channelId}`;
    this.memberships.set({ ...this.memberships.get(), [key]: { ...value, at: Date.now() } });
  }

  async join(accountId: string, channelId: string) {
    const result = await this.callAs(accountId, 'conversations.join', { channel: channelId });
    if (!result.ok) throw new Error(String(result.error ?? 'join failed'));
    await this.checkMembership(accountId, channelId, true);
  }

  private makePicker() {
    const { members, elements } = this.api;
    const { Tooltip } = elements;

    const AltRow = ({
      alt,
      channelId,
      channelName,
      close,
    }: {
      alt: Alt | null;
      channelId?: string;
      channelName?: string;
      close: () => void;
    }) => {
      const acting = this.acting.use();
      this.memberships.use();
      this.composerFiles.use();
      const current = this.me() ?? '';
      const member = members.useMember(alt?.memberId ?? current);
      const [joining, setJoining] = React.useState(false);
      const [armed, setArmed] = React.useState(false);
      const [error, setError] = React.useState<string | null>(null);
      React.useEffect(() => {
        if (!armed) return;
        const timer = setTimeout(() => setArmed(false), JOIN_CONFIRM_MS);
        return () => clearTimeout(timer);
      }, [armed]);
      React.useEffect(() => {
        if (alt && channelId) void this.checkMembership(alt.accountId, channelId);
      }, [alt?.accountId, channelId]);
      const membership = alt && channelId ? this.membership(alt.accountId, channelId) : undefined;
      const selected = (alt?.accountId ?? null) === acting;
      const name = memberName(member) || alt?.label || 'You';
      const color = alt ? accountColor(this.host.prefs(), alt.accountId, this.altList()) : undefined;
      const locked = !selected && this.uploadsLocked();
      const shortcut = this.host.prefs()[alt?.accountId ?? this.signedInAccountId() ?? '']?.shortcut;
      const outside = !!membership && isOutside(membership) && !membership.canJoin;
      const joinable = !!alt && !!channelId && !!membership && !membership.member && membership.canJoin;
      const where = channelName ? `#${channelName}` : 'this channel';
      const status = locked ? (
        'Send or remove attachments to switch'
      ) : !alt ? (
        'Your signed-in account'
      ) : !channelId ? null : !membership ? (
        'Checking…'
      ) : membership.member ? (
        'In this conversation'
      ) : membership.canJoin ? (
        joining ? (
          'Joining…'
        ) : armed ? (
          `Click again to join ${where}`
        ) : (
          <>
            <span className="slick-actas-row__idle">Not in this channel</span>
            <span className="slick-actas-row__hover">Click to join</span>
          </>
        )
      ) : (
        'Not in this conversation'
      );
      return (
        <div className="slick-actas-pick" data-selected={selected}>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            aria-disabled={locked || outside || joining}
            disabled={locked || outside || joining}
            className="slick-actas-row"
            data-armed={armed || undefined}
            onClick={async () => {
              if (!joinable) {
                if (this.setActing(alt?.accountId ?? null)) close();
                return;
              }
              // Joining shows in the channel, so it takes a second click.
              if (!armed) {
                setArmed(true);
                setError(null);
                return;
              }
              setArmed(false);
              setJoining(true);
              try {
                await this.join(alt!.accountId, channelId!);
                if (this.setActing(alt!.accountId)) close();
              } catch (failure) {
                setError(failure instanceof Error ? failure.message : 'Could not join');
              } finally {
                setJoining(false);
              }
            }}
          >
            <AccountAvatar url={member?.profile?.image_48} color={color} />
            <span className="slick-actas-row__text">
              <span className="slick-actas-row__name">{name}</span>
              {(error || status) && <span className="slick-actas-row__hint">{error ?? status}</span>}
            </span>
            {shortcut && <kbd className="slick-actas-kbd">{formatCombo(shortcut, isMac())}</kbd>}
            {selected && <CheckIcon />}
          </button>
        </div>
      );
    };

    const ActAsPicker = () => {
      const acting = this.acting.use();
      const composer = React.useContext(this.composer);
      const [open, setOpen] = React.useState<{ x: number; y: number } | null>(null);
      const alt = acting ? this.actingAlt() : null;
      const member = members.useMember(alt?.memberId ?? this.me() ?? '');
      const name = memberName(member) || alt?.label;
      const tip = alt
        ? `Sending as ${name} (${CYCLE_HINT()} to switch)`
        : `Send as another account (${CYCLE_HINT()} to switch)`;
      return (
        <>
          <Tooltip tip={tip} position="top">
            <button
              type="button"
              className="c-button-unstyled slick-actas-button"
              aria-label={tip}
              aria-haspopup="menu"
              aria-expanded={!!open}
              data-acting={!!alt}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                setOpen(open ? null : { x: box.right, y: box.top });
              }}
            >
              <MemberAvatar url={member?.profile?.image_48} size={20} />
              {alt && <span className="slick-actas-button__name">{name}</span>}
              <svg className="slick-actas-button__caret" viewBox="0 0 20 20" width="12" height="12" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M5.7 7.3a1 1 0 0 1 1.4 0L10 10.2l2.9-2.9a1 1 0 1 1 1.4 1.4l-3.6 3.6a1 1 0 0 1-1.4 0L5.7 8.7a1 1 0 0 1 0-1.4"
                />
              </svg>
            </button>
          </Tooltip>
          {open && (
            <Popover at={open} above alignEnd onClose={() => setOpen(null)} label="Send as">
              <div className="slick-actas-heading">
                Send as
                <kbd className="slick-actas-kbd">{CYCLE_HINT()}</kbd>
              </div>
              <AltRow
                alt={null}
                channelId={composer.channelId}
                channelName={composer.channelName}
                close={() => setOpen(null)}
              />
              <div className="slick-actas-separator" role="separator" />
              {this.altList().map((entry) => (
                <AltRow
                  key={entry.accountId}
                  alt={entry}
                  channelId={composer.channelId}
                  channelName={composer.channelName}
                  close={() => setOpen(null)}
                />
              ))}
              {this.host.openManage && (
                <>
                  <div className="slick-actas-separator" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="slick-actas-row slick-actas-row--plain"
                    onClick={() => {
                      setOpen(null);
                      this.host.openManage?.();
                    }}
                  >
                    <span className="slick-actas-row__name">Manage accounts…</span>
                  </button>
                </>
              )}
            </Popover>
          )}
        </>
      );
    };
    return ActAsPicker;
  }

  private installKeys() {
    document.addEventListener(
      'keydown',
      (event) => {
        if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return;
        if (event.code !== 'BracketRight' && event.code !== 'BracketLeft') return;
        if (!this.altList().length) return;
        event.preventDefault();
        event.stopPropagation();
        this.cycle(event.code === 'BracketRight' ? 1 : -1);
      },
      { capture: true, signal: this.api.signal },
    );
  }

  private socketInfo(): { url: string; gateway?: string } | null {
    const teamId = this.host.teamId();
    if (!teamId) return null;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('endpoints-v') || !key.endsWith(`-${teamId}`)) continue;
      try {
        const socket = JSON.parse(localStorage.getItem(key) ?? '{}')?.socketUrl;
        if (typeof socket?.url === 'string')
          return { url: socket.url, gateway: typeof socket.context === 'string' ? socket.context : undefined };
      } catch {}
    }
    return { url: 'wss://wss-primary.slack.com/' };
  }

  private livePending = new Map<string, Promise<boolean>>();
  private readonly liveOpen = new Set<string>();

  async ensureLive(accountId: string, waitMs = 0): Promise<boolean> {
    if (!this.host.config().liveConnection) return false;
    const teamId = this.host.teamId();
    if (!teamId) return false;
    const key = `${accountId}:${teamId}`;
    if (this.liveOpen.has(key)) return true;
    const socket = this.socketInfo();
    if (!socket) return false;
    let pending = this.livePending.get(key);
    if (!pending) {
      pending = this.api.main
        .call<boolean>('liveOpen', accountId, teamId, socket)
        .catch((error: unknown) => {
          this.host.log('Live connection failed', error);
          return false;
        })
        .finally(() => this.livePending.delete(key));
      this.livePending.set(key, pending);
    }
    if (!waitMs) return pending;
    return Promise.race([pending, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), waitMs))]);
  }

  private async sendTyping(accountId: string, channelId: string, threadTs?: string) {
    if (!(await this.ensureLive(accountId))) return;
    await this.api.main.call('liveTyping', accountId, this.host.teamId(), channelId, threadTs).catch(() => {});
  }

  private installLive() {
    // Slack doesn't fire its typing thunk for slash commands, so warm the socket on any keystroke.
    document.addEventListener(
      'input',
      (event) => {
        const alt = this.actingAlt();
        if (!alt || !(event.target instanceof Element) || !event.target.closest('[data-qa="message_input"]')) return;
        void this.ensureLive(alt.accountId);
      },
      { capture: true, signal: this.api.signal },
    );
    this.api.main.on('live-status', (payload) => {
      const { accountId, teamId, state } = (payload ?? {}) as { accountId?: string; teamId?: string; state?: string };
      if (state === 'open') this.liveOpen.add(`${accountId}:${teamId}`);
      else this.liveOpen.delete(`${accountId}:${teamId}`);
    });
    this.api.main.on('live-event', (payload) => {
      const { accountId, teamId, event } = (payload ?? {}) as {
        accountId?: string;
        teamId?: string;
        event?: Record<string, unknown>;
      };
      if (!event || teamId !== this.host.teamId() || typeof event.channel !== 'string') return;
      const ts = typeof event.ts === 'string' ? event.ts : `${(Date.now() / 1000).toFixed(6)}`;
      const alt = this.altList().find((entry) => entry.accountId === accountId);
      remember(this.ephemerals, `${event.channel}:${ts}`, {
        ...event,
        ts,
        is_ephemeral: true,
        slick_visible_to: alt?.memberId,
      });
      this.api.redux.refresh();
    });
    this.api.messages.injectMessages(() => this.ephemerals.values());
  }

  private installRestore() {
    const check = () => {
      if (this.host.config().restore !== 'navigate') return;
      const channel = this.api.channels.getCurrentChannelId();
      if (this.lastChannel && channel !== this.lastChannel && this.acting.get()) this.setActing(null);
      this.lastChannel = channel;
    };
    const store = this.api.redux.getStore();
    const unsubscribe = store?.subscribe?.(check);
    this.api.signal.addEventListener('abort', () => unsubscribe?.(), { once: true });
  }

  private afterSend() {
    if (this.host.config().restore === 'send') this.setActing(null);
    else this.armRestoreTimer();
  }

  private armRestoreTimer() {
    clearTimeout(this.restoreTimer);
    if (!this.acting.get() || this.host.config().restore !== 'timeout') return;
    this.restoreTimer = setTimeout(() => this.setActing(null), this.host.config().restoreMinutes * 60_000);
  }

  onSettingsChange() {
    this.armRestoreTimer();
    if (!this.host.config().liveConnection) void this.api.main.call('liveClose').catch(() => {});
  }

  applyColor() {
    const alt = this.actingAlt();
    const color = alt ? accountColor(this.host.prefs(), alt.accountId, this.altList()) : null;
    this.api.setStyle(color ? `:root { --slick-actas-color: ${color}; }` : null, 'send-as-color');
  }
}

function countOf(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (value instanceof Map || value instanceof Set) return value.size;
  return value && typeof value === 'object' ? Object.keys(value).length : 0;
}

// A failed check (offline, rate limited) shouldn't block sending; only a definite "not in it" does.
function isOutside(membership: Membership): boolean {
  if (membership.member) return false;
  return !membership.error || /channel_not_found|not_in_channel|is_archived/.test(membership.error);
}

const CSS = `
.slick-actas .c-wysiwyg_container {
  border-color: var(--slick-actas-color, var(--dt_color-content-hgl-1)) !important;
  box-shadow: inset 0 0 0 1px var(--slick-actas-color, var(--dt_color-content-hgl-1)) !important;
}
.slick-actas .ql-placeholder .c-texty_input__placeholder { display: inline; }
.slick-actas-button {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; max-width: 180px;
  margin-right: 6px; padding: 0 6px 0 4px; border-radius: 6px; color: var(--dt_color-content-sec, inherit);
}
.slick-actas-button:hover, .slick-actas-button[aria-expanded="true"] {
  background: var(--dt_color-surf-ter, #fff1); color: var(--dt_color-content-pry, inherit);
}
.slick-actas-button .slick-actas-avatar { border-radius: 4px; }
.slick-actas-button[data-acting="true"] { color: var(--dt_color-content-pry, inherit); }
.slick-actas-button[data-acting="true"] .slick-actas-avatar {
  box-shadow: 0 0 0 2px var(--slick-actas-color, var(--dt_color-content-hgl-1));
}
.slick-actas-button__name { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.slick-actas-button__caret { flex: 0 0 auto; opacity: .8; }
.slick-actas-row[data-armed] .slick-actas-row__hint { color: inherit; opacity: 1; font-weight: 700; }
.slick-actas-row__hover { display: none; }
.slick-actas-row:not(:disabled):is(:hover, :focus-visible) .slick-actas-row__hover { display: inline; }
.slick-actas-row:not(:disabled):is(:hover, :focus-visible) .slick-actas-row__idle { display: none; }

`;
