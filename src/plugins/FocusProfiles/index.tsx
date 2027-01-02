import { SlickPlugin, type MenuTemplateItem, type ShortcutHandle } from '$slick';
import { formatCombo } from '../../shared/shortcut.ts';
import {
  Editor,
  ManagePanel,
  type Candidate,
  type EditorContext,
  type EmojiTrigger,
  type SectionInfo,
} from './editor.tsx';
import * as meta from './meta.ts';
import {
  applySchedule,
  chooseProfile,
  classify,
  coerceSidebarPages,
  coerceState,
  DEFAULT_PAGES,
  hasRule,
  isConversationId,
  isUserId,
  newProfile,
  nextProfileName,
  NO_SECTIONS,
  notificationChannel,
  pageForRow,
  pageForView,
  pageLabel,
  personLevel,
  resolveLevel,
  toggleRule,
  type FocusState,
  type Level,
  type Profile,
  type Rule,
  type RuleKind,
  type PageId,
  type Sections,
  type SidebarPage,
} from './rules.ts';
import { primaryView } from '../ChatTabs/tabs.ts';
import { Blocked } from './blocked.tsx';
import { css } from './style.ts';
import {
  activityChannel,
  composerDestinations,
  hidesDestinationOption,
  keep,
  mergePages,
  mpimLabel,
  projectSuggestions,
  readSections,
  sidebarPageIds,
  sliceKeys,
  viewConversation,
  withoutEmptySections,
  withoutHiddenChannels,
  type Hides,
} from './surfaces.ts';
import {
  adjustActivityBadges,
  adjustTotal,
  clearCounts,
  hiddenActivity,
  hiddenCounts,
  threadsHaveUnreads,
  type Hidden,
} from './unreads.ts';
import type { Store } from '../../app/store.ts';
import { FocusTrigger, setSwitcherHost, Switcher, TargetIcon, type SwitcherContext } from './switcher.tsx';

type SyncResult = { json: string; conflict: boolean };
type Data = Record<string, any>;
type ViewInfo = { container?: string; view?: { id?: string; viewType?: string; params?: { threadId?: unknown } } };
type ViewContainer = React.Context<ViewInfo | null>;
type HeldStatus = {
  profile: string;
  set: { text: string; emoji: string };
  previous: { text: string; emoji: string; expiration: number };
  since: number;
  snoozeUntil?: number;
  overridden?: boolean;
};

const STATE_KEY = 'state';
const PAGES_KEY = 'sidebarPages';
const TICK_MS = 30_000;
const SYNC_MS = 15_000;
const PICKER_TIMEOUT_MS = 5_000;
// Our own status change reaches Slack's store over RTM; don't mistake the lag for a manual edit.
const SETTLE_MS = 60_000;
const SNOOZE_MINUTES = 24 * 60;
const MENU_KEY = 'slick-focus-profiles';
// Slack's grey focus mode theme, in the shape of its ia_theme pref.
const GREY_THEME = {
  primary: { palette: 'gray' },
  highlight1: { palette: 'gray' },
  highlight2: { palette: 'mojito' },
  important: { palette: 'gray' },
  brightness: 6,
  sidebarInverted: true,
  useCustomHex: false,
};
const isViewContainerContext = (exp: any): exp is ViewContainer =>
  exp?.$$typeof === Symbol.for('react.context') && exp.displayName === 'ViewContainerContext';

export default class FocusProfiles extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = ['notifications', 'redux', 'members', 'elements', 'modal'] as const;
  static readonly liveSettings = Object.keys(meta.settings);

  private store!: Store<FocusState>;
  private sections!: Store<SectionInfo[]>;
  private sidebarPages!: Store<SidebarPage[]>;
  private pagesRead = false;
  private switcherOpen!: Store<boolean>;
  private switcherAnchor!: Store<HTMLElement | null>;
  private focus!: Store<string | null>;
  private emojiPicker!: Store<EmojiTrigger | null>;
  private viewContainer!: Store<ViewContainer | null>;
  private switcher?: SwitcherContext;
  private choosing = false;
  private pickerTimeout?: ReturnType<typeof setTimeout>;
  private savedJson = '';
  private writes = 0;
  private reads = 0;
  private macAvailable = false;
  private saving: Promise<unknown> = Promise.resolve();
  private sectionsLoaded = false;
  private sectionIndex: Sections = NO_SECTIONS;
  private sectionsRaw: unknown;
  private sectionsSignature = '';
  private levels = new Map<string, Level>();
  private revealed = new Set<string>();
  private statusQueue: Promise<void> = Promise.resolve();
  private statusBackoff = 0;
  private timers: ReturnType<typeof setInterval>[] = [];
  private totals?: { version: number; sources: unknown[]; hidden: Hidden };
  private version = 0;
  private readonly ProfileTarget = React.createContext<string | null>(null);

  async start() {
    this.store = new this.api.Store<FocusState>({ profiles: [], active: null, scheduled: null });
    this.sections = new this.api.Store<SectionInfo[]>([]);
    this.sidebarPages = new this.api.Store<SidebarPage[]>(DEFAULT_PAGES);
    void this.api.storage.get<unknown>(PAGES_KEY, null).then((stored) => {
      const pages = coerceSidebarPages(stored);
      // The sidebar may have been read already, and that's newer.
      if (pages && this.api.isActive() && !this.pagesRead) this.sidebarPages.set(pages);
    });
    this.switcherOpen = new this.api.Store<boolean>(false);
    this.switcherAnchor = new this.api.Store<HTMLElement | null>(null);
    this.focus = new this.api.Store<string | null>(null);
    this.emojiPicker = new this.api.Store<EmojiTrigger | null>(null);
    this.viewContainer = new this.api.Store<ViewContainer | null>(null);
    void this.api.waitForComponent<any>('Connect(EmojiMenuTrigger)').then((picker) => this.emojiPicker.set(picker));
    void this.api
      .waitForExport<ViewContainer>(isViewContainerContext)
      .then((context) => this.viewContainer.set(context));
    this.api.setStyle(css);
    this.patchSidebar();
    this.patchActivityAndSearch();
    this.patchNotifications();
    this.patchUnreads();
    this.patchViews();
    this.patchMenus();
    this.patchTopBar();
    this.patchFocusMode();
    setSwitcherHost(this.switcherContext);
    this.api.settings.addTab({
      label: 'Focus profiles',
      icon: <TargetIcon size={16} />,
      render: () => <Editor ctx={this.editorContext} />,
    });
    this.api.settings.panel(() => <ManagePanel ctx={this.editorContext} open={() => this.openEditor()} />);
    const mac = /Mac/.test(navigator.userAgent);
    this.switcherShortcut = this.api.shortcuts.register({
      id: 'switcher',
      title: 'Open the profile switcher',
      when: 'Focus profiles keyboard shortcut setting is on',
      defaults: () => [mac ? 'Alt+Meta+F' : 'Ctrl+Alt+F'],
    });
    window.addEventListener('keydown', this.onKeyDown, { capture: true, signal: this.api.signal });
    window.addEventListener('focus', () => void this.pull(), { signal: this.api.signal });

    if (this.macDesktop) this.api.main.on('profiles-changed', () => void this.pull());
    await this.pull();
    if (!this.api.isActive()) return;
    this.syncSections();
    this.tick();
    this.timers.push(
      setInterval(() => this.tick(), TICK_MS),
      setInterval(() => void this.pull(), SYNC_MS),
      setInterval(() => this.syncSections(), 500),
    );
  }

  async stop() {
    this.finishChoosing();
    if (this.switcher) setSwitcherHost(null);
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    // Hand back the status and snooze we set; the profile itself stays chosen for next time.
    await this.statusQueue;
    await this.releaseStatus().catch((error) => this.log('could not restore your status', error));
  }

  onSettingsChange() {
    // Re-render the switcher and Slack's focus button for the new settings.
    this.store.set({ ...this.state });
    this.invalidate();
  }

  get state(): FocusState {
    return this.store.get();
  }

  get active(): Profile | undefined {
    if (this.choosing) return;
    const { profiles, active } = this.state;
    return active ? profiles.find((profile) => profile.id === active) : undefined;
  }

  // ---- state -------------------------------------------------------------

  private get macDesktop() {
    return this.api.loader === 'electron' && /Mac/.test(navigator.userAgent);
  }

  private async pull() {
    const writes = this.writes;
    const read = ++this.reads;
    await this.saving;
    const native = this.macDesktop
      ? await this.api.main.call<SyncResult | null>('sync').catch((error) => {
          this.log('could not sync macOS Focus', error);
          return null;
        })
      : null;
    const stored = native ? JSON.parse(native.json) : await this.api.storage.get<unknown>(STATE_KEY, null);
    if (!this.api.isActive() || writes !== this.writes || read !== this.reads) return;
    this.macAvailable = !!native;
    const json = native?.json ?? JSON.stringify(stored);
    if (json === this.savedJson) return;
    const next = coerceState(stored);
    if (!next.profiles.length) this.finishChoosing();
    else if (!this.savedJson && this.api.isStartup && this.config.showOnStartup === true) {
      this.choosing = true;
      this.pickerTimeout = setTimeout(() => {
        if (!this.api.isActive()) return;
        console.warn('[slick] [Focus Profiles] Startup picker did not open. Resuming the saved profile.');
        this.finishChoosing();
        this.apply({ ...this.state });
      }, PICKER_TIMEOUT_MS);
    }
    this.savedJson = json;
    this.apply(next);
  }

  setState = (update: (state: FocusState) => FocusState) => {
    const current = this.state;
    const next = coerceState(update(current));
    const native = this.macAvailable;
    this.savedJson = JSON.stringify(next);
    this.writes++;
    this.apply(next);
    this.saving = this.saving
      .then(async () => {
        if (native) {
          // Replay only this edit if a Focus or another window changed the saved state.
          let expected = JSON.stringify(current);
          let edit = next;
          for (let attempt = 0; attempt < 8; attempt++) {
            const result = await this.api.main.call<SyncResult>('sync', expected, JSON.stringify(edit));
            if (!result.conflict) return;
            expected = result.json;
            edit = coerceState(update(JSON.parse(expected)));
          }
          throw new Error('Focus profiles changed while saving');
        }
        if (!(await this.api.storage.set(STATE_KEY, next))) throw new Error('Storage write failed');
      })
      .catch((error) => {
        this.log('could not save focus profiles', error);
        if (this.api.isActive()) void this.pull();
      });
  };

  private finishChoosing() {
    clearTimeout(this.pickerTimeout);
    this.choosing = false;
  }

  setActive = (id: string | null) => {
    this.finishChoosing();
    this.setState((state) => chooseProfile(state, id));
  };

  private apply(next: FocusState) {
    const before = this.active;
    this.store.set(next);
    const after = this.active;
    this.invalidate();
    if (before?.id !== after?.id) {
      this.revealed.clear();
      this.statusBackoff = 0;
    }
    this.syncStatus();
  }

  private removeUnreadPatches: (() => void)[] = [];
  private removeGreyPatch: (() => void) | null = null;
  private removeSilentSidebarPatch: (() => void) | null = null;

  private invalidate() {
    this.levels.clear();
    this.version++;
    this.syncReduxPatches(true);
  }

  private tick() {
    if (this.macAvailable) return this.syncStatus();
    const next = applySchedule(this.state, new Date());
    if (next !== this.state) this.setState(() => next);
    else this.syncStatus();
  }

  // ---- levels ------------------------------------------------------------

  levelOf = (id: string): Level => {
    const profile = this.active;
    if (!profile) return 'notify';
    let level = this.levels.get(id);
    if (!level) {
      const channel = this.api.redux.getRawState()?.channels?.[id];
      level = resolveLevel(profile, classify(id, channel), this.sectionIndex);
      // An unloaded channel can't say whether it is a DM yet; look again next time.
      if (channel) this.levels.set(id, level);
    }
    // Opened anyway: shown, but still quiet.
    return level === 'hide' && this.revealed.has(id) ? 'quiet' : level;
  };

  hides = (id: unknown): boolean => isConversationId(id) && this.levelOf(id) === 'hide';

  private hidesPerson = (id: string): boolean => {
    const profile = this.active;
    return !!profile && id !== this.api.members.getCurrentMemberId() && personLevel(profile, id) === 'hide';
  };

  private readonly suggestionHides: Hides = { conversation: (id) => this.hides(id), person: this.hidesPerson };

  // ---- surfaces ----------------------------------------------------------

  private patchSidebar() {
    this.api.patchComponent<Data>('ChannelSidebar', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      const profile = this.active;
      const pageIds = Array.isArray(props.rows) ? sidebarPageIds(props.rows) : [];
      const pagesSignature = pageIds.join();
      React.useEffect(() => {
        if (!pageIds.length) return;
        this.syncPages(pageIds);
        // Virtual list rows can land after this commit.
        const retry = setTimeout(() => this.syncPages(pageIds), 1000);
        return () => clearTimeout(retry);
      }, [pagesSignature, profile?.id]);
      const rows = Array.isArray(props.rows)
        ? keep(props.rows, (row) =>
            row?.type === 'channel' ? !this.hides(row.id) : !profile || !pageForRow(profile, row?.key),
          )
        : props.rows;
      return (
        <Original {...props} rows={profile && Array.isArray(rows) ? withoutEmptySections(rows, this.hides) : rows} />
      );
    });
    for (const name of ['ActivityDM', 'DmsListItem', 'DmsChannel']) {
      this.api.patchComponent<Data>(name, (Original) => (props) => {
        this.api.redux.usePatchVersion();
        this.store.use();
        return this.hides(props.channelId ?? props.result?.channel?.id) ? null : <Original {...props} />;
      });
    }
    this.api.patchComponent<Data>('BaseChannelSectionHeading', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      if (!this.active) return <Original {...props} />;
      const hide = (list: unknown) => this.shown(list, (id) => id);
      return (
        <Original
          {...props}
          sidebarSections={this.sectionLists(props.sidebarSections)}
          channelSectionReadHiddenChannels={hide(props.channelSectionReadHiddenChannels)}
          channelSectionMutedHiddenChannels={hide(props.channelSectionMutedHiddenChannels)}
          channelSectionUnreadWithNoMentionsHiddenChannels={hide(
            props.channelSectionUnreadWithNoMentionsHiddenChannels,
          )}
        />
      );
    });
    this.api.patchComponent<Data>('DmsList', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      const channelIds = Array.isArray(props.channelIds)
        ? keep(props.channelIds, (id) => !this.hides(id))
        : props.channelIds;
      const dms = Array.isArray(props.dms) ? keep(props.dms, (dm) => !this.hides(dm?.channel?.id)) : props.dms;
      return <Original {...props} channelIds={channelIds} dms={dms} />;
    });
  }

  /** Follows the sidebar's pages, so the editor can offer ones Slack adds. */
  private syncPages(ids: PageId[]) {
    if (ids.length) this.pagesRead = true;
    const previous = this.sidebarPages.get();
    const next = mergePages(previous, ids, (id) => {
      const name = document.querySelector<HTMLElement>(
        `.c-virtual_list__item[data-item-key="${CSS.escape(id)}"] .p-channel_sidebar__name`,
      );
      return name?.textContent?.trim() || undefined;
    });
    if (next === previous) return;
    this.sidebarPages.set(next);
    void this.api.storage.set(PAGES_KEY, next);
  }

  private shownCache = new WeakMap<object, { version: number; out: unknown[] }>();

  /** `list` without hidden conversations, as the same array until it or the profile changes. */
  private shown(list: unknown, idOf: (item: any) => unknown): unknown {
    if (!Array.isArray(list)) return list;
    const cached = this.shownCache.get(list);
    if (cached?.version === this.version) return cached.out;
    const out = keep(list, (item) => !this.hides(idOf(item)));
    this.shownCache.set(list, { version: this.version, out });
    return out;
  }

  private sectionListsCache?: { raw: unknown; version: number; out: unknown };

  /** Every section heading gets the same object; filter it once per change. */
  private sectionLists(raw: unknown) {
    const cache = this.sectionListsCache;
    if (cache && cache.raw === raw && cache.version === this.version) return cache.out;
    const out = withoutHiddenChannels(raw, this.hides);
    this.sectionListsCache = { raw, version: this.version, out };
    return out;
  }

  private patchActivityAndSearch() {
    for (const name of [
      'ActivityItem',
      'ActivityRowContentSenderAvatarLayout',
      'ActivityRowContentSingleLine',
      'ActivityRowContentMultiLine',
      'ActivityRowContentDense',
      'ActivityRowContentDetailed',
      'ActivityThread',
    ]) {
      this.api.patchComponent<Data>(name, (Original) => (props) => {
        this.api.redux.usePatchVersion();
        this.store.use();
        return this.hides(activityChannel(props)) ? null : <Original {...props} />;
      });
    }
    this.api.patchComponent<Data>('UnreadsList', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      if (!this.active) return <Original {...props} />;
      const shown = (frames: unknown) => this.shown(frames, (frame) => frame?.channelId);
      return <Original {...props} frames={shown(props.frames)} hydratedFrames={shown(props.hydratedFrames)} />;
    });
    this.api.patchComponent<Data>('MessageListItem', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      const message = props.result?.messages?.[0];
      return this.hides(message?.channel ?? props.result?.channel?.id) ? null : <Original {...props} />;
    });
    this.api.patchComponent<Data>('SearchAutocomplete', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      const state = this.store.use();
      const view = React.useMemo(
        () => projectSuggestions(props.suggestions ?? [], props.selectedIndex, this.suggestionHides),
        [props.suggestions, props.selectedIndex, state],
      );
      React.useLayoutEffect(() => {
        if (view.needsSync && view.nextSourceIndex != null)
          props.onSuggestionSelected({ selectedIndex: view.nextSourceIndex, setText: false });
      }, [view, props.onSuggestionSelected]);
      return (
        <Original
          {...props}
          suggestions={view.suggestions}
          selectedIndex={view.selectedIndex}
          onSuggestionSelected={(selection: Data) =>
            props.onSuggestionSelected({ ...selection, selectedIndex: view.sourceIndex(selection.selectedIndex) })
          }
          onAccept={(...args: unknown[]) => view.canAccept && props.onAccept(...args)}
        />
      );
    });
    this.api.patchComponent<Data>('SearchInputBox', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      const state = this.store.use();
      const view = React.useMemo(
        () => projectSuggestions(props.suggestions ?? [], props.autocompleteSelectedIndex, this.suggestionHides),
        [props.suggestions, props.autocompleteSelectedIndex, state],
      );
      return (
        <Original
          {...props}
          suggestions={view.suggestions}
          autocompleteSelectedIndex={view.selectedIndex}
          onEnter={(...args: unknown[]) => view.canAccept && props.onEnter(...args)}
        />
      );
    });
  }

  private patchNotifications() {
    this.api.notifications.filter(({ payload }) => {
      if (!this.active) return true;
      const channel = notificationChannel(payload);
      return !channel || this.levelOf(channel) === 'notify';
    });
  }

  private patchUnreads() {
    this.syncReduxPatches();
  }

  private syncReduxPatches(refreshExisting = false) {
    let changed = false;

    const wantUnread = Boolean(this.active);
    if (wantUnread && !this.removeUnreadPatches.length) {
      changed = true;
      const perConversation = (key: string, entry: unknown) =>
        this.active && this.hides(key) ? clearCounts(entry) : entry;
      this.removeUnreadPatches = [
        this.api.redux.patchSlice('unreadChannelCounts', perConversation),
        this.api.redux.patchSlice('filteredUnreadChannelCounts', perConversation),
        this.api.redux.patchSlice('unreadCounts', (key, value) =>
          this.active ? adjustTotal(key, value, this.hiddenTotals(), this.hides) : value,
        ),
        // The Threads page lists these.
        this.api.redux.patchSlice('allThreads', (key, value) =>
          this.active && key === 'threads' && Array.isArray(value)
            ? keep(value, (thread) => !this.hides(String(thread?.threadKey ?? '').split('-')[0]))
            : value,
        ),
        // These read other slices, so a per-entry slice patch would keep stale results.
        this.api.redux.patchState((state) => {
          if (!this.active) return state;
          const activity = this.withField(
            state.activityIA4,
            'unreadActivityV2BadgeCounts',
            [state.activity?.itemsByKey],
            (counts) => adjustActivityBadges(counts, hiddenActivity(state, this.hides)),
          );
          const totals = this.withField(state.unreadCounts, 'threadsHasUnreads', [this.hiddenTotals()], (value) =>
            threadsHaveUnreads(value, this.hiddenTotals()),
          );
          if (activity === state.activityIA4 && totals === state.unreadCounts) return state;
          return { ...state, activityIA4: activity, unreadCounts: totals };
        }),
      ];
    } else if (!wantUnread && this.removeUnreadPatches.length) {
      changed = true;
      const removals = this.removeUnreadPatches;
      this.removeUnreadPatches = [];
      for (const remove of removals) remove();
    }

    const wantGrey = Boolean(this.active?.grey);
    if (wantGrey !== !!this.removeGreyPatch) {
      changed = true;
      if (wantGrey) {
        this.removeGreyPatch = this.api.redux.patchSlice('userPrefs', (key, value) =>
          key === 'ia_theme' && this.active?.grey ? GREY_THEME : value,
        );
      } else {
        const remove = this.removeGreyPatch;
        this.removeGreyPatch = null;
        remove?.();
      }
    }

    const wantSilentSidebar = this.replacesFocusMode;
    if (wantSilentSidebar !== !!this.removeSilentSidebarPatch) {
      changed = true;
      if (wantSilentSidebar) {
        this.removeSilentSidebarPatch = this.api.redux.patchSlice('silentSidebar', (key, value) =>
          key === 'focusModeActiveStartTs' && this.replacesFocusMode ? null : value,
        );
      } else {
        const remove = this.removeSilentSidebarPatch;
        this.removeSilentSidebarPatch = null;
        remove?.();
      }
    }

    if (!changed && refreshExisting) this.api.redux.refresh();
  }

  private fieldCache = new WeakMap<object, Map<string, { inputs: unknown[]; version: number; out: object }>>();

  /** `source` with one field replaced, kept identical while the source, its inputs and the profile stay the same. */
  private withField(source: unknown, field: string, inputs: unknown[], adjust: (value: unknown) => unknown): any {
    if (!source || typeof source !== 'object') return source;
    let fields = this.fieldCache.get(source);
    if (!fields) this.fieldCache.set(source, (fields = new Map()));
    const cached = fields.get(field);
    if (cached?.version === this.version && cached.inputs.every((input, i) => input === inputs[i])) return cached.out;
    const value = (source as Data)[field];
    const adjusted = adjust(value);
    // Slack keeps some slice data on the prototype.
    const out =
      adjusted === value
        ? source
        : Object.assign(Object.create(Object.getPrototypeOf(source)), source, { [field]: adjusted });
    fields.set(field, { inputs, version: this.version, out });
    return out;
  }

  private hiddenTotals(): Hidden {
    const state = this.api.redux.getRawState();
    const sources = [state?.unreadChannelCounts, state?.filteredUnreadChannelCounts, state?.unreadCounts];
    const cached = this.totals;
    if (cached?.version === this.version && cached.sources.every((source, i) => source === sources[i]))
      return cached.hidden;
    const isDm = (id: string) => {
      const channel = state?.channels?.[id];
      return channel ? !!(channel.is_im || channel.is_mpim) : id.startsWith('D');
    };
    const hidden = hiddenCounts(state, this.hides, isDm);
    this.totals = { version: this.version, sources, hidden };
    return hidden;
  }

  // ---- hidden views ------------------------------------------------------

  private patchViews() {
    // New message shows the picked conversation's recent history and sends straight to it.
    this.api.patchComponent<Data>('MessageListPreview', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      const blocked = this.blocked(props.channelId);
      return blocked ? <Blocked {...blocked} /> : <Original {...props} />;
    });
    this.api.patchComponent<Data>('ComposerPage', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      return <Original {...props} draftIsDisabled={props.draftIsDisabled || this.hidesDraft(props)} />;
    });
    // Its search, huddle and member buttons act on the picked conversation.
    this.api.patchComponent<Data>('ComposerSubheader', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      return (
        <div
          className={
            this.hidesDraft(props) ? 'slick-focus-subheader slick-focus-subheader--hidden' : 'slick-focus-subheader'
          }
        >
          <Original {...props} />
        </div>
      );
    });
    this.api.patchComponent<Data>('ConnectedSearcherSelect', (Original) => (props) => {
      const processOptions = props.processOptions;
      const destination = props.selectId === 'composer_page__destination' && typeof processOptions === 'function';
      const filtered = React.useMemo(
        () =>
          destination
            ? (...args: unknown[]) => {
                const filter = (options: unknown) =>
                  this.active && Array.isArray(options)
                    ? keep(options, (option) => !hidesDestinationOption(option, this.suggestionHides))
                    : options;
                const options = processOptions(...args);
                return typeof options?.then === 'function' ? options.then(filter) : filter(options);
              }
            : processOptions,
        [destination, processOptions],
      );
      return <Original {...props} processOptions={filtered} />;
    });
    const NoContainer: ViewContainer = React.createContext<ViewInfo | null>(null);
    this.api.patchComponent<Data>('RenderedViewContents', (Original) => (props) => {
      this.api.redux.usePatchVersion();
      this.store.use();
      const view = React.useContext(this.viewContainer.use() ?? NoContainer);
      const pane = view?.container === 'secondary';
      const primary = this.api.redux.useReduxState((state) =>
        pane ? viewConversation(primaryView(state) as Data) : undefined,
      );
      const id = viewConversation(view?.view);
      const blocked = view?.container !== 'sidebar' ? this.blocked(id) : null;
      // The main view already covers this conversation, so a thread pane beside it would cover it twice.
      const duplicate = !!blocked && pane && primary === id;
      React.useEffect(() => {
        if (duplicate) void this.api.redux.dispatchThunk('closeFlexpane').catch(() => {});
      }, [duplicate]);
      if (!blocked) return <Original {...props} />;
      if (duplicate) return null;
      return (
        <Original {...props}>
          <Blocked {...blocked} />
        </Original>
      );
    });
  }

  /** Whether a New message draft goes somewhere the active profile hides. */
  private hidesDraft(props: Data): boolean {
    if (!this.active) return false;
    const { conversations, people } = composerDestinations(props);
    return conversations.some((id) => !!this.blocked(id)) || people.some(this.hidesPerson);
  }

  /** What covers a view the active profile hides, if it does. */
  private blocked(id: string | undefined): React.ComponentProps<typeof Blocked> | null {
    const profile = this.active;
    if (!profile || !id || this.revealed.has(id)) return null;
    const page = pageForView(profile, id);
    let title: string;
    if (page) title = pageLabel(page, this.sidebarPages.get());
    else {
      // Until sections load, their channels look hidden.
      if (!this.sectionsLoaded && profile.rules.some((rule) => rule.kind === 'section')) return null;
      if (!this.hides(id)) return null;
      title = this.conversationLabel(id);
    }
    return {
      title,
      profile,
      elements: this.api.elements,
      reveal: () => {
        this.revealed.add(id);
        this.invalidate();
      },
      turnOff: () => this.setActive(null),
    };
  }

  conversationLabel = (id: string): string => {
    const state = this.api.redux.getRawState();
    const channel = state?.channels?.[id];
    if (channel?.is_im) return this.personName(channel.user) ?? 'This DM';
    if (channel?.is_mpim) return this.groupLabel(channel);
    return channel?.name ? `#${channel.name}` : 'This conversation';
  };

  private ruleLabel = (rule: Rule): string => {
    if (rule.kind === 'person') return this.personName(rule.id) ?? rule.label;
    if (rule.kind === 'section') return rule.label;
    const channel = this.api.redux.getRawState()?.channels?.[rule.id];
    if (!channel) return rule.label;
    return channel.is_mpim ? this.groupLabel(channel) : channel.name ? `#${channel.name}` : rule.label;
  };

  private groupLabel = (channel: Data): string =>
    mpimLabel(channel, this.personName, this.api.members.getCurrentMemberId() ?? undefined);

  personName = (id: string | undefined): string | undefined => {
    if (!id) return undefined;
    const member = this.api.members.getCachedMember(id);
    return member?.profile?.display_name || member?.profile?.real_name || member?.real_name || member?.name;
  };

  // ---- menus -------------------------------------------------------------

  /** The rule a conversation or person maps to, for the "Add to focus profile" menus. */
  private ruleFor(target: string): { kind: RuleKind; id: string; label: string } | null {
    if (isUserId(target)) return { kind: 'person', id: target, label: this.personName(target) ?? target };
    if (!isConversationId(target)) return null;
    const channel = this.api.redux.getRawState()?.channels?.[target];
    if (channel?.is_im && isUserId(channel.user))
      return { kind: 'person', id: channel.user, label: this.personName(channel.user) ?? channel.user };
    if (channel?.is_mpim) return { kind: 'mpim', id: target, label: this.groupLabel(channel) };
    return { kind: 'channel', id: target, label: this.conversationLabel(target) };
  }

  private profileMenu(target: string): MenuTemplateItem | null {
    const rule = this.ruleFor(target);
    if (!rule || (rule.kind === 'person' && rule.id === this.api.members.getCurrentMemberId())) return null;
    const { profiles } = this.state;
    const template: MenuTemplateItem[] = profiles.map((profile) => ({
      key: `${MENU_KEY}-${profile.id}`,
      label: `${hasRule(profile, rule.kind, rule.id) ? '✓ ' : ''}${profile.name}`,
      click: () =>
        this.setState((state) => ({
          ...state,
          profiles: state.profiles.map((each) => (each.id === profile.id ? toggleRule(each, rule) : each)),
        })),
    }));
    template.push(
      { key: `${MENU_KEY}-separator`, type: 'separator' },
      {
        key: `${MENU_KEY}-new`,
        label: 'New profile…',
        click: () => {
          const profile = toggleRule(newProfile(nextProfileName(profiles)), rule);
          this.setState((state) => ({ ...state, profiles: [...state.profiles, profile] }));
          this.openEditor(profile.id);
        },
      },
    );
    return { key: MENU_KEY, label: 'Add to focus profile', type: 'submenu', template };
  }

  private withProfileMenu(target: string | null, template: MenuTemplateItem[]): MenuTemplateItem[] {
    // Our own submenu renders through the same patched components.
    if (!target || template.some((item) => item?.key?.startsWith(MENU_KEY))) return template;
    const item = this.profileMenu(target);
    if (!item) return template;
    const danger = template.findIndex((entry) => entry?.danger);
    const at = danger < 0 ? template.length : template[danger - 1]?.type === 'separator' ? danger - 1 : danger;
    const next = [...template];
    next.splice(at, 0, item);
    return next;
  }

  private patchMenus() {
    this.api.patchComponent<{ channelId?: string; getTemplate?: () => MenuTemplateItem[] | undefined }>(
      'ChannelRowMenu',
      (Original) => (props) => {
        const { channelId, getTemplate } = props;
        if (!isConversationId(channelId) || !getTemplate) return <Original {...props} />;
        return (
          <Original
            {...props}
            getTemplate={() => {
              const template = getTemplate();
              return Array.isArray(template) ? this.withProfileMenu(channelId, template) : template;
            }}
          />
        );
      },
    );
    this.api.patchComponent<{ memberId?: string }>('RimetoMemberProfileOverflowMenu', (Original) => (props) => (
      <this.ProfileTarget.Provider value={props.memberId ?? null}>
        <Original {...props} />
      </this.ProfileTarget.Provider>
    ));
    this.api.patchComponent<{ template?: MenuTemplateItem[] }>('MenuFromTemplate', (Original) => (props) => {
      const member = React.useContext(this.ProfileTarget);
      if (!member || !Array.isArray(props.template)) return <Original {...props} />;
      return (
        <this.ProfileTarget.Provider value={null}>
          <Original {...props} template={this.withProfileMenu(member, props.template)} />
        </this.ProfileTarget.Provider>
      );
    });
    // Avatar context menus bypass the profile's MenuFromTemplate context.
    const addToMember = (template: unknown, member: { id?: string } | undefined) =>
      this.api.isActive() && Array.isArray(template) ? this.withProfileMenu(member?.id ?? null, template) : template;
    this.api.redux.patchThunk(
      'getMemberContextMenuTemplate',
      (original) =>
        function (this: unknown, ...args: any[]) {
          const thunk = original.apply(this, args);
          if (typeof thunk !== 'function') return thunk;
          const add = (template: unknown) => addToMember(template, args[0]);
          return Object.assign(function (this: unknown, ...inner: unknown[]) {
            const result = thunk.apply(this, inner);
            return result && typeof result.then === 'function' ? result.then(add) : add(result);
          }, thunk);
        },
    );
  }

  // ---- top bar -----------------------------------------------------------

  private patchTopBar() {
    this.api.patchComponent<Record<string, unknown>>('HelpButton', (Original) => (props) => (
      <>
        <Switcher />
        <Original {...props} />
      </>
    ));
  }

  // ---- Slack's focus mode -----------------------------------------------

  private get replacesFocusMode() {
    return this.config.replaceFocusMode !== false;
  }

  /** Never writes Slack's focus mode, which syncs across devices; only changes what this window reads. */
  private patchFocusMode() {
    this.syncReduxPatches();
    this.api.patchComponent<Data>('SilentSidebarTrigger', (Original) => (props) => {
      this.store.use();
      return this.replacesFocusMode ? <FocusTrigger /> : <Original {...props} />;
    });
    const replaces = () => this.api.isActive() && this.replacesFocusMode;
    const openSwitcher = () => {
      this.switcherAnchor.set(document.querySelector<HTMLElement>('.slick-focus-trigger'));
      this.switcherOpen.set(true);
    };
    this.api.redux.patchThunk(
      'toggleFocusMode',
      (original) =>
        function (this: unknown, ...args: unknown[]) {
          if (!replaces()) return original.apply(this, args);
          openSwitcher();
          return () => Promise.resolve();
        },
    );
  }

  private get switcherContext(): SwitcherContext {
    return (this.switcher ??= {
      store: this.store,
      open: this.switcherOpen,
      anchor: this.switcherAnchor,
      choosing: () => this.choosing,
      pickerOpened: () => clearTimeout(this.pickerTimeout),
      setActive: this.setActive,
      openEditor: () => this.openEditor(),
      showButton: () => this.config.showButton === true,
      elements: this.api.elements,
    });
  }

  private switcherShortcut?: ShortcutHandle;

  private onKeyDown = (event: KeyboardEvent) => {
    if (this.choosing || !this.config.shortcut || event.repeat) return;
    if (!this.switcherShortcut?.matches(event)) return;
    event.preventDefault();
    event.stopPropagation();
    this.switcherAnchor.set(null);
    this.switcherOpen.set(!this.switcherOpen.get());
  };

  openEditor = (select?: string) => {
    this.switcherOpen.set(false);
    this.switcherAnchor.set(null);
    this.focus.set(select ?? null);
    void this.api.settings.openTab().then((opened) => {
      if (opened || !this.api.isActive()) return;
      this.api.modal.openModal({
        title: 'Focus profiles',
        body: <Editor ctx={this.editorContext} />,
        showSubmitButton: false,
        cancelText: 'Done',
      });
    });
  };

  // ---- editor ------------------------------------------------------------

  private candidateCache?: { channels: unknown; members: unknown; list: Candidate[] };

  private candidates = (): Candidate[] => {
    const state = this.api.redux.getRawState();
    const channels = state?.channels;
    const members = state?.members;
    const cache = this.candidateCache;
    if (cache && cache.channels === channels && cache.members === members) return cache.list;
    const self = this.api.members.getCurrentMemberId();
    const list: Candidate[] = [];
    for (const id of sliceKeys(channels)) {
      const channel = channels[id];
      if (!isConversationId(id) || !channel || channel.is_archived || channel.isNonExistent) continue;
      if (channel.is_im) continue;
      if (channel.is_mpim) list.push({ kind: 'mpim', id, label: this.groupLabel(channel) });
      else if (channel.is_member) list.push({ kind: 'channel', id, label: `#${channel.name ?? id}` });
    }
    for (const id of sliceKeys(members)) {
      const member = members[id];
      if (!isUserId(id) || id === self || !member || member.deleted || member.isNonExistent) continue;
      const label = member.profile?.display_name || member.profile?.real_name || member.real_name || member.name;
      if (label)
        list.push({ kind: 'person', id, label, detail: member.name && member.name !== label ? member.name : '' });
    }
    this.candidateCache = { channels, members, list };
    return list;
  };

  private syncSections() {
    const raw = this.api.redux.getRawState()?.channelSections;
    if (!raw || raw === this.sectionsRaw) return;
    this.sectionsRaw = raw;
    const read = readSections(raw);
    if (!read) return;
    const signature = JSON.stringify([
      read.list,
      read.sections.channels,
      read.sections.dms,
      [...read.sections.members],
    ]);
    this.sectionsLoaded = true;
    if (signature === this.sectionsSignature) return;
    this.sectionsSignature = signature;
    this.sectionIndex = read.sections;
    this.sections.set(read.list);
    this.invalidate();
  }

  private get editorContext(): EditorContext {
    return {
      store: this.store,
      sections: this.sections,
      pages: this.sidebarPages,
      focus: this.focus,
      setState: this.setState,
      candidates: this.candidates,
      ruleLabel: this.ruleLabel,
      isPrivate: (id) => !!this.api.redux.getRawState()?.channels?.[id]?.is_private,
      emojiPicker: this.emojiPicker,
      switchHint: this.switchHint,
      macAvailable: this.macAvailable,
      setActive: this.setActive,
      elements: this.api.elements,
    };
  }

  private switchHint = () => {
    const combo = this.switcherShortcut?.combos()[0];
    const keys = combo ? formatCombo(combo, /Mac/.test(navigator.userAgent)) : '';
    const places = [
      this.replacesFocusMode && 'the focus button at the bottom of the sidebar',
      this.config.showButton === true && 'the focus button in the top bar',
    ].filter(Boolean);
    const shortcut = this.config.shortcut === true && !!keys;
    if (places.length) return `Turn one on from ${places.join(' or ')}${shortcut ? `, or press ${keys}` : ''}.`;
    if (shortcut) return `Press ${keys} to turn one on.`;
    return 'Turn one on with its switch below.';
  };

  // ---- status ------------------------------------------------------------

  private statusKey() {
    const id = this.api.members.getCurrentMemberId();
    return id ? `status:${id}` : null;
  }

  private syncStatus() {
    if (this.choosing || Date.now() < this.statusBackoff) return;
    this.statusQueue = this.statusQueue
      .then(() => this.applyStatus())
      .catch((error) => {
        // Don't retry a failing status call on every tick.
        this.statusBackoff = Date.now() + 5 * 60_000;
        this.log('could not update your status', error);
      });
  }

  private currentStatus() {
    const id = this.api.members.getCurrentMemberId();
    const profile = id ? this.api.members.getCachedMember(id)?.profile : undefined;
    return {
      text: String(profile?.status_text ?? ''),
      emoji: String(profile?.status_emoji ?? ''),
      expiration: Number(profile?.status_expiration) || 0,
    };
  }

  private async applyStatus() {
    const key = this.statusKey();
    if (!key || !this.api.isActive()) return;
    const held = await this.api.storage.get<HeldStatus | null>(key, null);
    const profile = this.active;
    const wanted = profile?.status.enabled ? profile : undefined;
    if (!wanted) {
      if (held) await this.releaseStatus(held);
      return;
    }
    const set = { text: wanted.status.text || wanted.name, emoji: wanted.status.emoji || wanted.emoji };
    const current = this.currentStatus();
    const ours = held && current.text === held.set.text && current.emoji === held.set.emoji;
    if (held?.profile === wanted.id && held.set.text === set.text && held.set.emoji === set.emoji) {
      if (held.overridden) return;
      if (!ours && Date.now() - held.since > SETTLE_MS) {
        await this.api.storage.set(key, { ...held, overridden: true });
        return;
      }
      if (wanted.status.dnd && (held.snoozeUntil ?? 0) - Date.now() < 60 * 60_000) await this.snooze(key, held);
      return;
    }
    const options = { rateLimitRetries: 2, signal: this.api.signal };
    await this.api.userAPI(
      'users.profile.set',
      {
        profile: JSON.stringify({ status_text: set.text, status_emoji: set.emoji, status_expiration: 0 }),
      },
      options,
    );
    const next: HeldStatus = {
      profile: wanted.id,
      set,
      previous: held && !held.overridden ? held.previous : current,
      since: Date.now(),
      snoozeUntil: held?.snoozeUntil,
    };
    if (!wanted.status.dnd && held?.snoozeUntil) {
      await this.api.userAPI('dnd.endSnooze', {}, options).catch(() => {});
      next.snoozeUntil = undefined;
    }
    await this.api.storage.set(key, next);
    if (wanted.status.dnd) await this.snooze(key, next);
  }

  private async snooze(key: string, held: HeldStatus) {
    await this.api.userAPI(
      'dnd.setSnooze',
      { num_minutes: String(SNOOZE_MINUTES) },
      { rateLimitRetries: 2, signal: this.api.signal },
    );
    await this.api.storage.set(key, { ...held, snoozeUntil: Date.now() + SNOOZE_MINUTES * 60_000 });
  }

  /** Only undoes what is still ours. No signal: this also runs from stop(). */
  private async releaseStatus(known?: HeldStatus) {
    const key = this.statusKey();
    if (!key) return;
    const held = known ?? (await this.api.storage.get<HeldStatus | null>(key, null));
    if (!held) return;
    const options = { rateLimitRetries: 2 };
    const current = this.currentStatus();
    if (!held.overridden && current.text === held.set.text && current.emoji === held.set.emoji) {
      const { previous } = held;
      const expired = previous.expiration && previous.expiration * 1000 <= Date.now();
      await this.api.userAPI(
        'users.profile.set',
        {
          profile: JSON.stringify(
            expired
              ? { status_text: '', status_emoji: '', status_expiration: 0 }
              : {
                  status_text: previous.text,
                  status_emoji: previous.emoji,
                  status_expiration: previous.expiration,
                },
          ),
        },
        options,
      );
    }
    if (held.snoozeUntil && held.snoozeUntil > Date.now())
      await this.api.userAPI('dnd.endSnooze', {}, options).catch(() => {});
    await this.api.storage.delete(key);
  }
}
