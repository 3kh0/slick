import { SlickPlugin, type MenuTemplateItem } from '$slick';
import { NOTIFICATION_THUNKS } from '../SelfCare/break.ts';
import { buildEmojiIndex, type EmojiIndex } from './emoji.ts';
import { Editor, type Candidate, type EditorContext, type SectionInfo } from './editor.tsx';
import * as meta from './meta.ts';
import {
  applySchedule,
  classify,
  clearCounts,
  coerceState,
  countContribution,
  hasRule,
  isConversationId,
  isUserId,
  newProfile,
  notificationChannel,
  personLevel,
  resolveLevel,
  toggleRule,
  type FocusState,
  type Level,
  type Profile,
  type RuleKind,
} from './rules.ts';
import { css } from './style.ts';
import { activityChannel, keep, mpimLabel, projectSuggestions, sliceKeys, type Hides } from './surfaces.ts';
import type { Store } from '../../app/store.ts';
import { Switcher, type SwitcherContext } from './switcher.tsx';

type Data = Record<string, any>;
type StoredSection = { id: string; name: string; emoji: string; ids: string[] };
type HeldStatus = {
  profile: string;
  set: { text: string; emoji: string };
  previous: { text: string; emoji: string; expiration: number };
  since: number;
  snoozeUntil?: number;
  overridden?: boolean;
};

const STATE_KEY = 'state';
const TICK_MS = 30_000;
const SYNC_MS = 15_000;
const SECTIONS_MS = 10 * 60_000;
// Our own status change reaches Slack's store over RTM; don't mistake the lag for a manual edit.
const SETTLE_MS = 60_000;
const SNOOZE_MINUTES = 24 * 60;
const MENU_KEY = 'slick-focus-profiles';

export default class FocusProfiles extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = ['redux', 'members', 'elements', 'modal'] as const;
  static readonly liveSettings = Object.keys(meta.settings);

  private store!: Store<FocusState>;
  private sections!: Store<SectionInfo[]>;
  private switcherOpen!: Store<boolean>;
  private switcher?: SwitcherContext;
  private savedJson = '';
  private writes = 0;
  private saving: Promise<unknown> = Promise.resolve();
  private sectionsLoaded = false;
  private sectionMembers = new Map<string, string[]>();
  private levels = new Map<string, Level>();
  private revealed = new Set<string>();
  private prompted: string | null = null;
  private emojiIndex?: Promise<EmojiIndex>;
  private statusQueue: Promise<void> = Promise.resolve();
  private statusBackoff = 0;
  private timers: ReturnType<typeof setInterval>[] = [];
  private totals = new WeakMap<object, { version: number; mentions: number; unreads: number }>();
  private version = 0;
  private readonly MenuTarget = React.createContext<string | null>(null);
  private readonly ProfileTarget = React.createContext<string | null>(null);

  async start() {
    this.store = new this.api.Store<FocusState>({ profiles: [], active: null, scheduled: null });
    this.sections = new this.api.Store<SectionInfo[]>([]);
    this.switcherOpen = new this.api.Store<boolean>(false);
    this.api.setStyle(css);
    this.patchSidebar();
    this.patchActivityAndSearch();
    this.patchNotifications();
    this.patchUnreads();
    this.patchMenus();
    this.patchTopBar();
    this.api.settings.panel(() => <Editor ctx={this.editorContext} />);
    window.addEventListener('keydown', this.onKeyDown, { capture: true, signal: this.api.signal });
    window.addEventListener('focus', () => void this.pull(), { signal: this.api.signal });

    await this.pull();
    if (!this.api.isActive()) return;
    void this.loadSections();
    this.tick();
    this.timers.push(
      setInterval(() => this.tick(), TICK_MS),
      setInterval(() => void this.pull(), SYNC_MS),
      setInterval(() => void this.loadSections(), SECTIONS_MS),
      setInterval(() => this.guardCurrentChannel(), 500),
    );
  }

  async stop() {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    // Hand back the status and snooze we set; the profile itself stays chosen for next time.
    await this.statusQueue;
    await this.releaseStatus().catch((error) => this.log('could not restore your status', error));
  }

  onSettingsChange() {
    // Re-render the switcher for the button setting.
    this.store.set({ ...this.state });
  }

  get state(): FocusState {
    return this.store.get();
  }

  get active(): Profile | undefined {
    const { profiles, active } = this.state;
    return active ? profiles.find((profile) => profile.id === active) : undefined;
  }

  // ---- state -------------------------------------------------------------

  private async pull() {
    const writes = this.writes;
    await this.saving;
    const stored = await this.api.storage.get<unknown>(STATE_KEY, null);
    // A save since this read began is newer than what we read.
    if (!this.api.isActive() || writes !== this.writes) return;
    const json = JSON.stringify(stored);
    if (json === this.savedJson) return;
    this.savedJson = json;
    this.apply(coerceState(stored));
  }

  setState = (update: (state: FocusState) => FocusState) => {
    const next = coerceState(update(this.state));
    this.savedJson = JSON.stringify(next);
    this.writes++;
    this.apply(next);
    this.saving = this.saving
      .then(() => this.api.storage.set(STATE_KEY, next))
      .then((ok) => {
        if (!ok) this.log('could not save focus profiles');
      })
      .catch((error) => this.log('could not save focus profiles', error));
  };

  setActive = (id: string | null) => this.setState((state) => ({ ...state, active: id }));

  private apply(next: FocusState) {
    const before = this.active;
    this.store.set(next);
    const after = this.active;
    this.invalidate();
    if (before?.id !== after?.id) {
      this.revealed.clear();
      this.prompted = null;
      this.statusBackoff = 0;
    }
    this.syncStatus();
    this.guardCurrentChannel();
  }

  private invalidate() {
    this.levels.clear();
    this.version++;
    this.api.redux.refresh();
  }

  private tick() {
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
      level = resolveLevel(profile, classify(id, channel), this.sectionMembers);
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
      const rows = Array.isArray(props.rows)
        ? keep(props.rows, (row) => row?.type !== 'channel' || !this.hides(row.id))
        : props.rows;
      return <Original {...props} rows={rows} />;
    });
    for (const name of ['ActivityDM', 'DmsListItem', 'DmsChannel']) {
      this.api.patchComponent<Data>(name, (Original) => (props) => {
        this.api.redux.usePatchVersion();
        this.store.use();
        return this.hides(props.channelId ?? props.result?.channel?.id) ? null : <Original {...props} />;
      });
    }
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
    const quiet = (args: unknown[]) => {
      if (!this.active) return false;
      const channel = notificationChannel(args[0]);
      return !!channel && this.levelOf(channel) !== 'notify';
    };
    for (const name of NOTIFICATION_THUNKS) {
      this.api.redux.patchThunk(
        name,
        (original) =>
          function (this: unknown, ...args: unknown[]) {
            // Veto before Slack plays a sound, bounces the dock or hands content to the OS.
            return quiet(args) ? () => Promise.resolve() : original.apply(this, args);
          },
      );
    }
  }

  private patchUnreads() {
    this.api.redux.patchSlice('unreadCounts', (key, entry) => {
      if (!this.active) return entry;
      if (isConversationId(key)) return this.hides(key) ? clearCounts(entry) : entry;
      if (typeof entry !== 'number') return entry;
      if (!/^total/i.test(key)) return entry;
      const hidden = this.hiddenTotals();
      if (/highlight|mention/i.test(key)) return Math.max(0, entry - hidden.mentions);
      if (/unread/i.test(key)) return Math.max(0, entry - hidden.unreads);
      return entry;
    });
  }

  private hiddenTotals(): { mentions: number; unreads: number } {
    const raw = this.api.redux.getRawState()?.unreadCounts;
    if (!raw || typeof raw !== 'object') return { mentions: 0, unreads: 0 };
    const cached = this.totals.get(raw);
    if (cached?.version === this.version) return cached;
    let mentions = 0;
    let unreads = 0;
    for (const key of sliceKeys(raw)) {
      if (!isConversationId(key) || !this.hides(key)) continue;
      const contribution = countContribution(raw[key]);
      mentions += contribution.mentions;
      if (contribution.unread) unreads++;
    }
    const result = { version: this.version, mentions, unreads };
    this.totals.set(raw, result);
    return result;
  }

  // ---- hidden channel guard ---------------------------------------------

  private guardCurrentChannel() {
    const id = currentChannelId();
    // Until sections load, their channels look hidden.
    const waiting = !this.sectionsLoaded && this.active?.rules.some((rule) => rule.kind === 'section');
    if (!id || waiting || !this.hides(id)) {
      if (id !== this.prompted) this.prompted = null;
      return;
    }
    if (this.prompted === id) return;
    this.prompted = id;
    const profile = this.active!;
    const handle = this.api.modal.openModal({
      title: `Hidden by ${profile.name}`,
      body: (
        <div className="slick-focus-guard">
          <div className="slick-focus-guard__text">
            <this.api.elements.MrkdwnElement
              text={`${escapeMrkdwn(this.conversationLabel(id))} is hidden by your ${profile.emoji} *${escapeMrkdwn(profile.name)}* focus profile.`}
            />
          </div>
          <button
            type="button"
            className="c-button-unstyled slick-focus-link"
            onClick={() => {
              handle?.close();
              this.setActive(null);
            }}
          >
            Turn off {profile.name}
          </button>
        </div>
      ),
      submitText: 'Open anyway',
      cancelText: 'Go back',
      onSubmit: () => {
        this.revealed.add(id);
        this.invalidate();
      },
      onCancel: () => history.back(),
    });
  }

  conversationLabel = (id: string): string => {
    const state = this.api.redux.getRawState();
    const channel = state?.channels?.[id];
    if (channel?.is_im) return this.personName(channel.user) ?? 'This DM';
    if (channel?.is_mpim) return mpimLabel(channel.name);
    return channel?.name ? `#${channel.name}` : 'This conversation';
  };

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
    if (channel?.is_mpim) return { kind: 'mpim', id: target, label: mpimLabel(channel.name) };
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
          const profile = toggleRule(newProfile(profiles.length ? `Profile ${profiles.length + 1}` : 'Work'), rule);
          this.setState((state) => ({ ...state, profiles: [...state.profiles, profile] }));
          this.openEditor(profile.id);
        },
      },
    );
    return { key: MENU_KEY, label: 'Add to focus profile', type: 'submenu', template };
  }

  private withProfileMenu(target: string | null, template: MenuTemplateItem[]): MenuTemplateItem[] {
    // Our own submenu renders through the same patched components.
    if (!target || template.some((item) => item.key.startsWith(MENU_KEY))) return template;
    const item = this.profileMenu(target);
    if (!item) return template;
    const danger = template.findIndex((entry) => entry.danger);
    const next = [...template];
    next.splice(danger < 0 ? next.length : danger, 0, item);
    return next;
  }

  private patchMenus() {
    for (const name of ['ChannelContextMenu', 'ConnectedChannel']) {
      this.api.patchComponent<{ id?: string }>(name, (Original) => (props) => (
        <this.MenuTarget.Provider value={props.id ?? null}>
          <Original {...props} />
        </this.MenuTarget.Provider>
      ));
    }
    this.api.patchComponent<{
      getTemplate?: () => MenuTemplateItem[];
      renderMenu?: (...args: any[]) => React.ReactNode;
    }>('ContextMenuTriggerWithKeyboardFocus', (Original) => (props) => {
      const channel = React.useContext(this.MenuTarget);
      if (!channel || !isConversationId(channel)) return <Original {...props} />;
      const { getTemplate, renderMenu } = props;
      return (
        <Original
          {...props}
          getTemplate={getTemplate ? () => this.withProfileMenu(channel, getTemplate()) : undefined}
          renderMenu={
            renderMenu
              ? (...args) => {
                  const menu = renderMenu(...args);
                  return React.isValidElement<{ template?: MenuTemplateItem[] }>(menu) &&
                    Array.isArray(menu.props.template)
                    ? React.cloneElement(menu, { template: this.withProfileMenu(channel, menu.props.template) })
                    : menu;
                }
              : undefined
          }
        />
      );
    });
    this.api.patchComponent<{ memberId?: string }>('RimetoMemberProfileOverflowMenu', (Original) => (props) => (
      <this.ProfileTarget.Provider value={props.memberId ?? null}>
        <Original {...props} />
      </this.ProfileTarget.Provider>
    ));
    this.api.patchComponent<{ template?: MenuTemplateItem[] }>('MenuFromTemplate', (Original) => (props) => {
      const member = React.useContext(this.ProfileTarget);
      if (!member || !Array.isArray(props.template)) return <Original {...props} />;
      return <Original {...props} template={this.withProfileMenu(member, props.template)} />;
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
        <Switcher ctx={this.switcherContext} />
        <Original {...props} />
      </>
    ));
  }

  private get switcherContext(): SwitcherContext {
    return (this.switcher ??= {
      store: this.store,
      open: this.switcherOpen,
      setActive: this.setActive,
      openEditor: () => this.openEditor(),
      showButton: () => this.config.showButton === true,
      elements: this.api.elements,
    });
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (!this.config.shortcut || event.repeat) return;
    if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey || event.code !== 'KeyF') return;
    event.preventDefault();
    event.stopPropagation();
    this.switcherOpen.set(!this.switcherOpen.get());
  };

  openEditor = (select?: string) => {
    this.switcherOpen.set(false);
    this.api.modal.openModal({
      title: 'Focus profiles',
      body: <Editor ctx={this.editorContext} initial={select} />,
      showSubmitButton: false,
      cancelText: 'Done',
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
      if (channel.is_mpim) list.push({ kind: 'mpim', id, label: mpimLabel(channel.name) });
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

  private loadEmoji = (): Promise<EmojiIndex> => {
    this.emojiIndex ??= this.api
      .userAPI('emoji.list', { include_categories: 'true' }, { signal: this.api.signal })
      .then(buildEmojiIndex)
      .catch((error) => {
        this.emojiIndex = undefined;
        throw error;
      });
    return this.emojiIndex;
  };

  private sectionsKey() {
    const id = this.api.members.getCurrentMemberId();
    return id ? `sections:${id}` : null;
  }

  private useSections(sections: StoredSection[]) {
    const members = new Map<string, string[]>();
    for (const section of sections) {
      for (const channel of section.ids) members.set(channel, [...(members.get(channel) ?? []), section.id]);
    }
    this.sectionMembers = members;
    this.sectionsLoaded = true;
    this.sections.set(sections.map(({ id, name, emoji, ids }) => ({ id, name, emoji, count: ids.length })));
    this.invalidate();
  }

  private async loadSections() {
    const key = this.sectionsKey();
    try {
      // Last known sections first, so section rules apply at startup.
      if (!this.sectionsLoaded && key) {
        const cached = await this.api.storage.get<StoredSection[] | null>(key, null);
        if (Array.isArray(cached) && this.api.isActive() && !this.sectionsLoaded) this.useSections(cached);
      }
      const response = await this.api.userAPI<{ channel_sections?: Data[] }>(
        'users.channelSections.list',
        {},
        { signal: this.api.signal },
      );
      if (!this.api.isActive()) return;
      const sections: StoredSection[] = [];
      for (const section of response.channel_sections ?? []) {
        const id = section?.channel_section_id;
        const ids = (section?.channel_ids_page?.channel_ids ?? []).filter(isConversationId);
        if (typeof id !== 'string' || !ids.length) continue;
        sections.push({ id, name: section.name || sectionName(section.type), emoji: section.emoji || '', ids });
      }
      this.useSections(sections);
      if (key) await this.api.storage.set(key, sections);
    } catch (error) {
      if (this.api.isActive()) this.log('could not load sidebar sections', error);
    }
  }

  private get editorContext(): EditorContext {
    return {
      store: this.store,
      sections: this.sections,
      setState: this.setState,
      candidates: this.candidates,
      loadEmoji: this.loadEmoji,
      elements: this.api.elements,
    };
  }

  // ---- status ------------------------------------------------------------

  private statusKey() {
    const id = this.api.members.getCurrentMemberId();
    return id ? `status:${id}` : null;
  }

  private syncStatus() {
    if (Date.now() < this.statusBackoff) return;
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

function currentChannelId(): string | undefined {
  return location.pathname.match(/^\/client\/[^/]+\/([CDG][A-Z0-9]+)/)?.[1];
}

function escapeMrkdwn(text: string): string {
  return text.replace(/[*_~`<>&]/g, '');
}

function sectionName(type: unknown): string {
  if (type === 'stars') return 'Starred';
  if (type === 'channels') return 'Channels';
  if (type === 'direct_messages') return 'Direct messages';
  return 'Section';
}
