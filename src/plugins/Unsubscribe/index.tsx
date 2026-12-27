import { SlickPlugin } from '$slick';
import * as meta from './meta.ts';
import { composerThread, subscriptionState, type ThreadTarget } from './thread.ts';

type ComposerProps = { channelId?: string; threadTs?: string };
type ComposerContextValue = ComposerProps;

export default class Unsubscribe extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['redux', 'elements'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private busy = new Set<string>();
  private listeners = new Set<() => void>();

  start() {
    this.installButton();
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private toast(message: string) {
    if (!this.api.isActive()) return;
    const Toast = this.api.getComponent<{ duration: number; children: React.ReactNode }>('Toast');
    if (!Toast) return;
    void this.api.redux
      .dispatchThunk('enqueueToast', { element: <Toast duration={4000}>{message}</Toast> })
      .catch(() => {});
  }

  private async ensureSubscription(target: ThreadTarget) {
    if (subscriptionState(this.api.redux.getRawState(), target) !== undefined) return;
    await this.api.redux.dispatchThunk('getSubscribed', { channelId: target.channelId, threadTs: target.threadTs });
  }

  private async toggle(target: ThreadTarget) {
    const key = `${target.channelId}-${target.threadTs}`;
    if (this.busy.has(key) || !this.api.isActive()) return;
    this.busy.add(key);
    this.notify();
    try {
      await this.ensureSubscription(target);
      if (!this.api.isActive()) return;
      const subscribed = subscriptionState(this.api.redux.getRawState(), target) !== false;
      await this.api.redux.dispatchThunk('updateThreadSubscription', {
        channelId: target.channelId,
        ts: target.threadTs,
        subscribed: !subscribed,
        messageContainerType: 'thread',
      });
      if (!this.api.isActive()) return;
      this.toast(subscribed ? 'Turned off notifications for replies.' : 'You’ll get notifications for new replies.');
    } catch {
      this.toast('Couldn’t update thread notifications.');
    } finally {
      this.busy.delete(key);
      this.notify();
    }
  }

  private installButton() {
    const { Tooltip } = this.api.elements;
    const ComposerContext = React.createContext<ComposerContextValue>({});
    const subscribe = (listener: () => void) => {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    };

    const Button = () => {
      this.api.redux.usePatchVersion();
      const composer = React.useContext(ComposerContext);
      const target = this.api.redux.useReduxState((state) =>
        composerThread(state, composer.channelId, composer.threadTs),
      );
      const subscribed = this.api.redux.useReduxState((state) =>
        target ? subscriptionState(state, target) : undefined,
      );
      const busy = React.useSyncExternalStore(subscribe, () =>
        target ? this.busy.has(`${target.channelId}-${target.threadTs}`) : false,
      );

      React.useEffect(() => {
        if (!target || subscribed !== undefined) return;
        void this.ensureSubscription(target).catch(() => {});
      }, [target?.channelId, target?.threadTs, subscribed]);

      if (!target) return null;
      const muted = subscribed === false;
      const label = muted ? 'Subscribe' : 'Unsubscribe';
      const tip = muted ? 'Get notified about new replies' : 'Turn off notifications for replies';
      return (
        <Tooltip tip={tip} position="top">
          <button
            type="button"
            className="c-button-unstyled c-wysiwyg_container__button slick-unsubscribe-button"
            aria-label={label}
            aria-pressed={muted}
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void this.toggle(target)}
          >
            {label}
          </button>
        </Tooltip>
      );
    };

    this.api.patchComponent<ComposerProps>('TextyButtons', (Original) => (props) => (
      <ComposerContext.Provider value={{ channelId: props.channelId, threadTs: props.threadTs }}>
        <Original {...props} />
      </ComposerContext.Provider>
    ));
    this.api.patchComponent<{ children?: React.ReactNode }>('TextyButtonOverflow', (Original) => (props) => (
      <Original {...props}>
        {props.children}
        <Button />
      </Original>
    ));
    this.api.setStyle(
      `.slick-unsubscribe-button {
        display: inline-flex;
        align-items: center;
        height: 28px;
        padding: 0 8px;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 700;
        color: var(--dt_color-content-pry);
        white-space: nowrap;
      }
      .slick-unsubscribe-button:hover { background: var(--dt_color-surf-ter); }
      .slick-unsubscribe-button[aria-pressed="true"] { color: var(--dt_color-content-sec); }
      .slick-unsubscribe-button:disabled { opacity: 0.6; cursor: progress; }`,
      'button',
    );
  }
}
