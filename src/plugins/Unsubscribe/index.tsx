import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { composerThreadKey, parseThreadKey, subscriptionState, type ThreadTarget } from './thread.ts';

type ComposerProps = { channelId?: string; threadTs?: string };

const TOAST_MS = 4000;

export default class Unsubscribe extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'elements'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private busy = new Set<string>();
  private checked = new Set<string>();
  private pending = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();

  start() {
    this.installButton();
  }

  stop() {
    this.busy.clear();
    this.checked.clear();
    this.pending.clear();
    this.listeners.clear();
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private toast(message: string) {
    if (!this.api.isActive()) return;
    try {
      const Toast = this.api.getComponent<{ duration: number; children: React.ReactNode }>('Toast');
      if (!Toast) return;
      void this.api.redux
        .dispatchThunk('enqueueToast', { element: <Toast duration={TOAST_MS}>{message}</Toast> })
        .catch(() => {});
    } catch {}
  }

  private ensureSubscription(target: ThreadTarget, key: string): Promise<void> {
    if (subscriptionState(this.api.redux.getRawState(), key) !== undefined) return Promise.resolve();
    const existing = this.pending.get(key);
    if (existing) return existing;
    const request = Promise.resolve(
      this.api.redux.dispatchThunk('getSubscribed', {
        channelId: target.channelId,
        threadTs: target.threadTs,
      }),
    )
      .then(() => undefined)
      .finally(() => {
        if (this.pending.get(key) === request) this.pending.delete(key);
      });
    this.pending.set(key, request);
    return request;
  }

  private fetchSubscription(target: ThreadTarget, key: string) {
    if (!this.api.isActive() || this.checked.has(key)) return;
    this.checked.add(key);
    void this.ensureSubscription(target, key).catch(() => {});
  }

  private async toggle(target: ThreadTarget, key: string) {
    if (this.busy.has(key) || !this.api.isActive()) return;
    this.busy.add(key);
    this.notify();
    try {
      await this.ensureSubscription(target, key);
      if (!this.api.isActive()) return;
      const subscribed = subscriptionState(this.api.redux.getRawState(), key) !== false;
      await this.api.redux.dispatchThunk('updateThreadSubscription', {
        channelId: target.channelId,
        ts: target.threadTs,
        subscribed: !subscribed,
        messageContainerType: 'thread',
      });
      if (!this.api.isActive()) return;
      this.toast(subscribed ? 'Turned off notifications for replies.' : 'You’ll get notifications for new replies.');
    } catch {
      if (this.api.isActive()) this.toast('Couldn’t update thread notifications.');
    } finally {
      this.busy.delete(key);
      this.notify();
    }
  }

  private installButton() {
    const { Tooltip } = this.api.elements;
    const ThreadContext = React.createContext<string | undefined>(undefined);
    const subscribe = (listener: () => void) => {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    };

    const Toggle = ({ threadKey }: { threadKey: string }) => {
      const target = React.useMemo(() => parseThreadKey(threadKey), [threadKey]);
      const subscribed = this.api.redux.useReduxState((state) => subscriptionState(state, threadKey));
      const busy = React.useSyncExternalStore(subscribe, () => this.busy.has(threadKey));

      React.useEffect(() => {
        if (target && subscribed === undefined) this.fetchSubscription(target, threadKey);
      }, [target, threadKey, subscribed]);

      if (!target) return null;
      const loading = subscribed === undefined;
      const muted = subscribed === false;
      const label = loading
        ? 'Checking thread notifications…'
        : muted
          ? 'Get notified about new replies'
          : 'Turn off notifications for replies';
      return (
        <Tooltip tip={label} position="top">
          <button
            type="button"
            className="c-button-unstyled c-icon_button c-icon_button--size_smedium c-wysiwyg_container__button c-icon_button--default slick-unsubscribe-button"
            aria-label={label}
            aria-pressed={loading ? undefined : muted}
            aria-busy={loading || busy || undefined}
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void this.toggle(target, threadKey)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {muted ? (
                <>
                  <path d="M8.6 8.6A6 6 0 0 0 6 13c0 3.5-1.5 5-2.5 6h13.8" />
                  <path d="M18 13a6 6 0 0 0-7.7-5.7" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                  <path d="M3 3l18 18" />
                </>
              ) : (
                <>
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </>
              )}
            </svg>
          </button>
        </Tooltip>
      );
    };

    const Button = () => {
      const key = React.useContext(ThreadContext);
      return key ? <Toggle threadKey={key} /> : null;
    };

    this.api.patchComponent<ComposerProps>('TextyButtons', (Original) => (props) => (
      <ThreadContext.Provider value={composerThreadKey(props.channelId, props.threadTs)}>
        <Original {...props} />
      </ThreadContext.Provider>
    ));
    this.api.patchComponent<{ children?: React.ReactNode }>('TextyButtonOverflow', (Original) => (props) => (
      <Original {...props}>
        {props.children}
        <Button />
      </Original>
    ));
    this.api.setStyle(
      `.slick-unsubscribe-button { color: var(--dt_color-content-imp, #e01e5a); }
      .slick-unsubscribe-button[aria-pressed="true"] { color: var(--dt_color-content-sec); }
      .slick-unsubscribe-button[aria-busy="true"] { opacity: 0.55; }
      .slick-unsubscribe-button:disabled { opacity: 0.6; cursor: progress; }`,
      'button',
    );
  }
}
