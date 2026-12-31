import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { composerThreadKey, parseThreadKey, subscriptionState, type ThreadTarget } from './thread.ts';

type ComposerProps = { channelId?: string; threadTs?: string };

const TOAST_MS = 4000;
const BUTTON_CLASS =
  'c-button-unstyled c-icon_button c-icon_button--size_smedium c-wysiwyg_container__button c-icon_button--default slick-unsubscribe-button';
const BUTTON_CSS = `
.slick-unsubscribe-button { color: var(--dt_color-content-imp, #e01e5a); }
.slick-unsubscribe-button[aria-pressed="true"] { color: var(--dt_color-content-sec); }
.slick-unsubscribe-button[aria-busy="true"] { opacity: 0.55; }
.slick-unsubscribe-button:disabled { opacity: 0.6; cursor: progress; }
`;

const BELL_PATHS = ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'] as const;
const BELL_OFF_PATHS = [
  'M8.6 8.6A6 6 0 0 0 6 13c0 3.5-1.5 5-2.5 6h13.8',
  'M18 13a6 6 0 0 0-7.7-5.7',
  'M10.3 21a1.94 1.94 0 0 0 3.4 0',
  'M3 3l18 18',
] as const;

const preventFocusLoss = (event: React.MouseEvent) => event.preventDefault();

function BellIcon({ muted }: { muted: boolean }) {
  const paths = muted ? BELL_OFF_PATHS : BELL_PATHS;
  return (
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
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export default class Unsubscribe extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'elements'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private busy = new Set<string>();
  private pending = new Map<string, Promise<void>>();
  private listeners = new Map<string, Set<() => void>>();

  start() {
    this.installButton();
  }

  stop() {
    this.busy.clear();
    this.pending.clear();
    this.listeners.clear();
  }

  private subscribeBusy(key: string, listener: () => void) {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(key);
    };
  }

  private notify(key: string) {
    const set = this.listeners.get(key);
    if (!set) return;
    for (const listener of set) listener();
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

  private async toggle(target: ThreadTarget, key: string, subscribed: boolean) {
    if (this.busy.has(key) || !this.api.isActive()) return;
    if (subscriptionState(this.api.redux.getRawState(), key) !== subscribed) return;
    this.busy.add(key);
    this.notify(key);
    try {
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
      this.notify(key);
    }
  }

  private installButton() {
    const { Tooltip } = this.api.elements;
    const ThreadContext = React.createContext<string | undefined>(undefined);

    const Toggle = React.memo(({ threadKey }: { threadKey: string }) => {
      const target = React.useMemo(() => parseThreadKey(threadKey), [threadKey]);
      const subscribed = this.api.redux.useReduxState((state) => subscriptionState(state, threadKey));
      const subscribe = React.useCallback(
        (listener: () => void) => this.subscribeBusy(threadKey, listener),
        [threadKey],
      );
      const getBusy = React.useCallback(() => this.busy.has(threadKey), [threadKey]);
      const busy = React.useSyncExternalStore(subscribe, getBusy);
      const [failed, setFailed] = React.useState(false);
      const check = React.useCallback(() => {
        if (!target || !this.api.isActive()) return;
        setFailed(false);
        void this.ensureSubscription(target, threadKey).then(
          () => setFailed(subscriptionState(this.api.redux.getRawState(), threadKey) === undefined),
          () => setFailed(true),
        );
      }, [target, threadKey]);

      React.useEffect(() => {
        if (subscribed === undefined) check();
      }, [check, subscribed]);

      if (!target) return null;
      const retry = subscribed === undefined && failed;
      const loading = subscribed === undefined && !retry;
      const muted = subscribed === false;
      const label = retry
        ? 'Couldn’t check thread notifications. Click to retry.'
        : loading
          ? 'Checking thread notifications…'
          : muted
            ? 'Get notified about new replies'
            : 'Turn off notifications for replies';
      return (
        <Tooltip tip={label} position="top">
          <button
            type="button"
            className={BUTTON_CLASS}
            aria-label={label}
            aria-pressed={subscribed === undefined ? undefined : muted}
            aria-busy={loading || busy || undefined}
            disabled={loading || busy}
            onMouseDown={preventFocusLoss}
            onClick={() => {
              if (retry) check();
              else if (subscribed !== undefined) void this.toggle(target, threadKey, subscribed);
            }}
          >
            <BellIcon muted={muted} />
          </button>
        </Tooltip>
      );
    });

    this.api.patchComponent<ComposerProps>('TextyButtons', (Original) => (props) => (
      <ThreadContext.Provider value={composerThreadKey(props.channelId, props.threadTs)}>
        <Original {...props} />
      </ThreadContext.Provider>
    ));
    this.api.patchComponent<{ children?: React.ReactNode }>('TextyButtonOverflow', (Original) => (props) => {
      const key = React.useContext(ThreadContext);
      if (!key) return <Original {...props} />;
      return (
        <Original {...props}>
          {props.children}
          <Toggle key={key} threadKey={key} />
        </Original>
      );
    });
    this.api.setStyle(BUTTON_CSS, 'button');
  }
}
