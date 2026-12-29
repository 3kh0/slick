import { SlickPlugin, type SlackChannel } from '$slick';
import {
  channelMatcher,
  filterHistory,
  hides,
  linkedTs,
  parseList,
  type Data,
  type History,
  type Rules,
} from './tickets.ts';
import * as meta from './meta.ts';

type Filtered = {
  messages: unknown;
  reactions: unknown;
  linked: string;
  version: number;
  history: History;
  hidden: number;
};

const PRIORITY =
  'M13.021 2.5c.782 0 1.508.406 1.917 1.071l3.228 5.25a2.25 2.25 0 0 1 0 2.358l-3.228 5.25a2.25 2.25 0 0 1-1.917 1.071H3.754c-1.642 0-2.732-1.702-2.044-3.192l1.842-3.993a.75.75 0 0 0 0-.63L1.71 5.693C1.022 4.202 2.112 2.5 3.754 2.5zM3.754 4a.75.75 0 0 0-.682 1.064l1.842 3.994a2.25 2.25 0 0 1 0 1.884l-1.842 3.993A.75.75 0 0 0 3.754 16h9.267a.75.75 0 0 0 .639-.357l3.228-5.25a.75.75 0 0 0 0-.786l-3.228-5.25A.75.75 0 0 0 13.02 4z';
const PRIORITY_DISMISS =
  'M16.468 2.469a.75.75 0 0 1 1.06 1.061l-14 14a.75.75 0 0 1-1.06-1.061zm1.698 6.352a2.25 2.25 0 0 1 0 2.358l-3.228 5.25A2.25 2.25 0 0 1 13.02 17.5H5.632l1.5-1.5h5.889a.75.75 0 0 0 .639-.357l3.228-5.25a.75.75 0 0 0 0-.786l-1.281-2.083 1.09-1.09zM13.02 2.5c.355 0 .699.085 1.007.24L12.768 4H3.753a.75.75 0 0 0-.681 1.064l1.842 3.994a2.25 2.25 0 0 1 0 1.884l-.783 1.695-2.63 2.63a2.24 2.24 0 0 1 .208-.96l1.842-3.992a.75.75 0 0 0 0-.63L1.71 5.693C1.022 4.202 2.112 2.5 3.753 2.5z';

export default class HideResolved extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = ['redux', 'elements'] as const;
  static readonly liveSettings = ['active', 'channels', 'hide', 'openEmoji', 'resolvedEmoji'];

  private rules: Rules = { open: new Set(), resolved: new Set() };
  private isHelpChannel: (name: string | undefined) => boolean = () => false;
  private revealed = new Set<string>();
  private version = 0;
  private filtered = new WeakMap<object, Filtered>();
  private hiddenBy = new WeakMap<object, number>();
  private listeners = new Set<() => void>();
  private removePatch: (() => void) | null = null;

  private syncPatch(refreshExisting = false) {
    const want = this.config.active === true;
    if (want !== !!this.removePatch) {
      if (want) {
        this.removePatch = this.api.redux.patchState((state) => {
          if (!state.channelHistory) return state;
          return {
            ...state,
            channelHistory: this.api.redux.mapEntries<History>(state.channelHistory, (key, history) =>
              history && !key.includes('-') ? this.filter(state, key, history).history : history,
            ),
          };
        });
      } else {
        const remove = this.removePatch;
        this.removePatch = null;
        remove?.();
      }
      return;
    }
    if (refreshExisting && want) this.api.redux.refresh();
  }

  start() {
    this.load();
    this.syncPatch();
    this.patchHeader();
    this.installButton();
  }

  onSettingsChange() {
    this.load();
    this.version++;
    this.syncPatch(true);
    for (const listener of this.listeners) listener();
  }

  private load() {
    this.rules = {
      open: new Set(parseList(this.config.openEmoji)),
      resolved: new Set(parseList(this.config.resolvedEmoji)),
    };
    this.isHelpChannel = channelMatcher(this.config.channels);
  }

  private refresh() {
    this.version++;
    this.api.redux.refresh();
  }

  private applies(state: Data, channelId: string): boolean {
    return (
      this.config.active &&
      !this.revealed.has(channelId) &&
      this.isHelpChannel((state.channels?.[channelId] as SlackChannel)?.name)
    );
  }

  private filter(state: Data, channelId: string, history: History): { history: History; hidden: number } {
    if (!this.applies(state, channelId)) return { history, hidden: 0 };
    const messages = state.messages?.[channelId];
    const reactions = state.reactions;
    const linked = linkedTs(state.viewUiState, channelId);
    const cached = this.filtered.get(history);
    if (
      cached &&
      cached.messages === messages &&
      cached.reactions === reactions &&
      cached.linked === linked &&
      cached.version === this.version
    )
      return cached;
    const notOpen = this.config.hide === 'notOpen';
    const keep = new Set(linked.split(','));
    const result = filterHistory(history, (ts) => {
      if (keep.has(ts)) return false;
      return hides(messages?.[ts], messages, reactions, channelId, this.rules, notOpen);
    });
    const entry = { messages, reactions, linked, version: this.version, ...result };
    this.filtered.set(history, entry);
    this.hiddenBy.set(entry.history, entry.hidden);
    return entry;
  }

  private hiddenCount(state: Data, channelId: string): number {
    const history = state.channelHistory?.[channelId];
    return (history && this.hiddenBy.get(history)) || 0;
  }

  private toggle(channelId: string) {
    if (this.revealed.has(channelId)) this.revealed.delete(channelId);
    else this.revealed.add(channelId);
    this.refresh();
  }

  private installButton() {
    const { Tooltip } = this.api.elements;
    const subscribe = (listener: () => void) => {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    };
    const ChannelContext = React.createContext<string | undefined>(undefined);
    const Toggle = () => {
      this.api.redux.usePatchVersion();
      const channelId = React.useContext(ChannelContext);
      const help = this.api.redux.useReduxState((state) =>
        channelId ? this.isHelpChannel(state.channels?.[channelId]?.name) : false,
      );
      const active = React.useSyncExternalStore(subscribe, () => this.config.active === true);
      if (!help) return null;
      const label = active ? 'Stop hiding resolved tickets' : 'Hide resolved tickets';
      return (
        <Tooltip tip={label} position="top">
          <button
            type="button"
            className="c-button-unstyled c-icon_button c-icon_button--size_smedium c-wysiwyg_container__button c-icon_button--default slick-hide-resolved-button"
            aria-label={label}
            aria-pressed={active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void this.api.settings.set('active', !active)}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path d={active ? PRIORITY : PRIORITY_DISMISS} />
            </svg>
          </button>
        </Tooltip>
      );
    };
    this.api.patchComponent<{ channelId?: string }>('TextyButtons', (Original) => (props) => (
      <ChannelContext.Provider value={props.channelId}>
        <Original {...props} />
      </ChannelContext.Provider>
    ));
    this.api.patchComponent<{ children?: React.ReactNode }>('TextyButtonOverflow', (Original) => (props) => (
      <Original {...props}>
        {props.children}
        <Toggle />
      </Original>
    ));
  }

  private patchHeader() {
    const { SvgIcon, Tooltip } = this.api.elements;
    this.api.patchComponent<{ channel?: SlackChannel | string }>('ViewHeaderSearch', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      const channelId = typeof props.channel === 'string' ? props.channel : props.channel?.id;
      const info = this.api.redux.useReduxState((state) => {
        if (!this.config.active || !channelId || !this.isHelpChannel(state.channels?.[channelId]?.name))
          return undefined;
        return this.revealed.has(channelId) ? -1 : this.hiddenCount(state, channelId);
      });
      if (info === undefined || !channelId) return <Original {...props} />;
      const revealed = info < 0;
      const what = this.config.hide === 'notOpen' ? 'hidden' : 'resolved';
      const label = revealed ? `Hide ${what} messages` : info ? `Show ${info} ${what}` : 'Showing open tickets';
      return (
        <>
          <Tooltip tip={label}>
            <button
              type="button"
              className={`c-button-unstyled slick-hide-resolved${revealed ? ' slick-hide-resolved--revealed' : ''}`}
              aria-label={label}
              aria-pressed={!revealed}
              data-qa="slick-hide-resolved"
              onClick={() => this.toggle(channelId)}
            >
              <SvgIcon name={revealed ? 'check-circle' : 'check-circle-filled'} size={18} />
              {!revealed && info > 0 && <span>{info}</span>}
            </button>
          </Tooltip>
          <Original {...props} />
        </>
      );
    });
    this.api.setStyle(`
      .slick-hide-resolved {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 28px;
        min-width: 28px;
        padding: 0 6px;
        border-radius: 6px;
        color: var(--dt_color-content-pry);
        font-size: 13px;
        font-weight: 600;
        justify-content: center;
      }
      .slick-hide-resolved:hover { background: var(--dt_color-surf-ter); }
      .slick-hide-resolved--revealed { color: var(--dt_color-content-sec); }
    `);
  }
}
