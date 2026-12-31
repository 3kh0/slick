// Listens at the RTM router, puts deleted messages back through
// injectMessages (messages + channelHistory), and styles rows via a component
// patch.

import { SlickPlugin, type ComponentType, type RtmEvent, type SlackMessage } from '$slick';
import { diffWordsWithSpace } from 'diff';
import * as meta from './meta.ts';
import { ROOT_CLASS as STREAMER_CLASS } from '../StreamerMode/css.ts';
import {
  MAX_EDIT_TEXT,
  condense,
  evictable,
  mergeEntry,
  normalize,
  trim,
  visibleEdits,
  withEditView,
  type Edit,
  type EditView,
} from './retention.ts';
import { IgnoredSenders } from './ignored.ts';
import { ImageArchive, type SavedImage } from './images.ts';
import { blocksText, clip, hasEvasionPadding, messageText, tokenCodec, unescapeText } from './content.ts';
import { timelineTimestamps, type ListProps } from './timeline.ts';
import { withLoggedReplies } from './threads.ts';

type LogEntry = {
  channel: string;
  ts: string;
  user?: string;
  deleted?: boolean;
  evaded?: boolean;
  message?: SlackMessage;
  edits?: Edit[];
  originalOnly?: boolean;
  at: number;
};

type Loaded = { entries: Map<string, LogEntry>; dirty: Set<string> };

type RowProps = {
  msg?: SlackMessage;
  message?: SlackMessage;
  channelId?: string;
  className?: string;
};

type ApiRequest = { method?: string; args?: { channel?: string; ts?: string } };
type ApiThunk = (...args: unknown[]) => unknown;

/** Old single-blob layout; migrated to per-entry keys on load. */
const LEGACY_STORAGE_KEY = 'log';
const ENTRY_PREFIX = 'entry:';
const RECENT_CAP = 400;
const ROW_COMPONENTS = ['MessageWrapper', 'ThreadRootGeneric', 'ThreadReplyGeneric'] as const;
const ANCHOR_EVENT_TYPES = new Set(['anchor', 'anchor_poll']);

function channelOf(event: RtmEvent, msg?: SlackMessage): string {
  if (typeof event.channel === 'string' && event.channel) return event.channel;
  if (typeof event.channel_id === 'string' && event.channel_id) return event.channel_id;
  if (typeof msg?.channel === 'string' && msg.channel) return msg.channel;
  return '';
}

function tsOf(event: RtmEvent, msg?: SlackMessage): string {
  if (typeof event.deleted_ts === 'string' && event.deleted_ts) return event.deleted_ts;
  if (typeof msg?.ts === 'string' && msg.ts) return msg.ts;
  if (typeof event.ts === 'string' && event.ts) return event.ts;
  return '';
}

function userOf(msg?: SlackMessage, event?: RtmEvent): string {
  if (typeof msg?.user === 'string' && msg.user) return msg.user;
  if (typeof event?.user === 'string' && event.user) return event.user;
  return '';
}

function isDeleteEvent(event: RtmEvent): boolean {
  const message = event.message as SlackMessage | undefined;
  return (
    event.type === 'message_deleted' ||
    event.subtype === 'message_deleted' ||
    message?.subtype === 'tombstone' ||
    message?.subtype === 'thread_hidden'
  );
}

function isChangeEvent(event: RtmEvent): boolean {
  return event.type === 'message_changed' || event.subtype === 'message_changed';
}

function asInjected(previous: SlackMessage, channel: string, ts: string): SlackMessage {
  const message: SlackMessage = { ...previous, channel, ts };
  if (message.subtype === 'tombstone' || message.subtype === 'message_deleted' || message.subtype === 'thread_hidden')
    delete message.subtype;
  delete message.hidden;
  return trim(message);
}

function hasContent(message: SlackMessage | undefined): boolean {
  return !!message && (typeof message.text === 'string' || blocksText(message) !== undefined);
}

/** Compare blocks with blocks, or fallback text with fallback text. Omission is not tampering. */
function comparableText(message: SlackMessage, other: SlackMessage): string | undefined {
  if (blocksText(message) !== undefined && blocksText(other) !== undefined) return messageText(message);
  if (typeof message.text === 'string' && typeof other.text === 'string') return messageText({ text: message.text });
  return undefined;
}

export default class MessageLogger extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['elements', 'members', 'messages', 'react', 'redux', 'rtm', 'menu'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = [
    'hideWhileStreaming',
    'deletedStyle',
    'editDisplay',
    'collapseEdits',
    'retentionDays',
    'ignoreEditsFrom',
    'ignoreChannels',
    'allowBotEditsFrom',
  ];

  private readonly entries = new Map<string, LogEntry>();
  private readonly legacyEntries = new Map<string, LogEntry>();
  private readonly recent = new Map<string, SlackMessage>();
  private readonly recentEvasion = new Set<string>();
  private readonly dirty = new Set<string>();
  /** Dismissals must outlive a flush until the startup snapshot is merged. */
  private restoreDismissals: Set<string> | null = null;
  private restoreEditViews: Map<string, EditView> | null = null;
  private writes: Promise<void> = Promise.resolve();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private rowTimer: ReturnType<typeof setTimeout> | null = null;
  private seenRow = false;
  private images: ImageArchive | null = null;
  private readonly expanded = new Set<string>();
  private ignoredChannels = new Set<string>();
  private readonly ignoredSenders = new IgnoredSenders((id) => this.api.members.getMember(id));

  private readonly EditContext = React.createContext<{
    id: string;
    ts: string;
    edits: Edit[];
    originalOnly?: boolean;
    blocks: boolean;
    evaded?: boolean;
    deleted?: boolean;
  } | null>(null);

  private readonly ImageContext = React.createContext<SavedImage[]>([]);

  start() {
    this.images = new ImageArchive(this.api.storage, this.api.signal, () => this.api.redux.refresh());
    // Not awaited: reading ~1000 entry files can outlast the lifecycle timeout
    // while Slack is booting, and the listeners below must not wait on it.
    void this.restore().catch((error) => console.error('[slick] MessageLogger could not restore its log:', error));

    this.updateIgnored();
    this.api.rtm.on('message', (event) => {
      if (event.hidden || isDeleteEvent(event) || isChangeEvent(event)) return;
      this.remember(event);
    });
    this.api.rtm.on('message_deleted', (event) => this.record(event));
    this.api.rtm.on('message_changed', (event) => this.record(event));

    this.api.messages.injectMessages(() => this.injectable(), { channelHistory: false, enumerateMessages: false });
    this.patchTimeline();
    this.api.setStyle(this.css(), 'deleted');
    this.patchRows();
    this.patchMenu();
    this.patchReplies();
    this.followStreamerMode();
  }

  private concealed(): boolean {
    return !!this.config.hideWhileStreaming && document.documentElement.classList.contains(STREAMER_CLASS);
  }

  private followStreamerMode() {
    let streaming = document.documentElement.classList.contains(STREAMER_CLASS);
    const observer = new MutationObserver(() => {
      const next = document.documentElement.classList.contains(STREAMER_CLASS);
      if (next === streaming) return;
      streaming = next;
      if (this.config.hideWhileStreaming) this.api.redux.refresh();
    });
    observer.observe(document.documentElement, { attributeFilter: ['class'] });
    this.api.signal.addEventListener('abort', () => observer.disconnect());
  }

  onSettingsChange() {
    this.updateIgnored();
    this.api.setStyle(this.css(), 'deleted');
    // Apply lowered retention now, not at the next delete.
    if (this.cap()) this.flush();
    this.api.redux.refresh();
  }

  stop() {
    if (this.rowTimer) clearTimeout(this.rowTimer);
    this.rowTimer = null;
    this.flush();
  }

  private accept(loaded: Loaded, key: string, entry: LogEntry | null | undefined): boolean {
    if (!entry || typeof entry !== 'object') return false;
    if (typeof entry.channel !== 'string' || typeof entry.ts !== 'string') return false;
    loaded.entries.set(key, entry);
    if (normalize(entry)) loaded.dirty.add(key);
    return true;
  }

  /** One key per entry so a delete doesn't rewrite the whole log (the blob reached 881 KB). */
  private async restore() {
    const dismissed = new Set<string>();
    const toggled = new Map<string, EditView>();
    this.restoreDismissals = dismissed;
    this.restoreEditViews = toggled;
    try {
      const started = performance.now();
      // Kept apart from `entries`/`dirty` until merged: a stop() mid-load flushes
      // `dirty`, and a dirty key missing from `entries` is deleted from disk.
      const loaded: Loaded = { entries: new Map(), dirty: new Set() };
      const stored = await this.api.storage.entries<LogEntry>(ENTRY_PREFIX);
      for (const [key, entry] of stored) this.accept(loaded, key.slice(ENTRY_PREFIX.length), entry);

      const legacy = await this.api.storage.get<Record<string, LogEntry> | null>(LEGACY_STORAGE_KEY, null);
      if (this.api.signal.aborted) return;
      const hasLegacy = !!legacy && typeof legacy === 'object';
      if (hasLegacy) {
        let migrated = 0;
        for (const [key, entry] of Object.entries(legacy)) {
          // A per-entry copy is newer.
          if (loaded.entries.has(key)) continue;
          if (!this.accept(loaded, key, entry)) continue;
          loaded.dirty.add(key);
          migrated++;
        }
        this.log(`migrated ${migrated} entries out of the single-blob log`);
      }

      // Anything in `entries` already was recorded live while this was loading.
      for (const [key, entry] of loaded.entries) {
        // A dismissal also rejects older edits if new live activity has since
        // recreated the entry. Keep that live entry without merging the snapshot.
        if (dismissed.has(key)) continue;
        const live = this.entries.get(key);
        if (live || loaded.dirty.has(key)) this.dirty.add(key);
        const merged = live ? mergeEntry(entry, live) : entry;
        const view = toggled.get(key);
        this.setEntry(key, view === undefined ? merged : withEditView(merged, view));
      }
      this.cap();
      this.flush();
      // Only once the migrated entries are written, so a crash can't lose them.
      if (hasLegacy) this.writes = this.writes.then(() => this.api.storage.delete(LEGACY_STORAGE_KEY)).then(() => {});
      this.api.redux.refresh();
      await this.images?.restore(() => [...this.entries].filter(([, entry]) => entry.deleted).map(([key]) => key));
      const ms = Math.round(performance.now() - started);
      this.log(`logging deletes and edits (${this.entries.size} stored, loaded in ${ms}ms)`);
    } finally {
      this.restoreDismissals = null;
      this.restoreEditViews = null;
    }
  }

  private key(channel: string, ts: string) {
    return `${channel}:${ts}`;
  }

  private remember(event: RtmEvent) {
    const channel = channelOf(event, event as SlackMessage);
    const ts = tsOf(event, event as SlackMessage);
    if (!channel || !ts || this.ignoredChannels.has(channel)) return;
    if (isDeleteEvent(event) || this.entries.get(this.key(channel, ts))?.deleted) return;
    if (hasEvasionPadding(event)) this.recentEvasion.add(this.key(channel, ts));
    this.recent.delete(this.key(channel, ts));
    this.recent.set(this.key(channel, ts), JSON.parse(JSON.stringify(trim({ ...event, channel, ts }))));
    this.captureImages(this.key(channel, ts), event as SlackMessage);
    while (this.recent.size > RECENT_CAP) {
      const first = this.recent.keys().next().value;
      if (first === undefined) break;
      this.recent.delete(first);
      this.recentEvasion.delete(first);
    }
  }

  private record(event: RtmEvent) {
    const result = isDeleteEvent(event)
      ? this.recordDelete(event)
      : isChangeEvent(event)
        ? this.recordEdit(event)
        : undefined;
    void result?.catch((error) => this.log('could not record message', error));
  }

  private captureImages(key: string, message: SlackMessage) {
    if (!this.config.saveImages || this.skipSelf(userOf(message)) || this.skipAnchor(message)) return;
    // Slack normalizes history files to IDs; RTM messages can carry full objects.
    const files = this.api.redux.getRawState()?.files;
    this.images?.capture(key, {
      ...message,
      files: Array.isArray(message.files)
        ? message.files.map((file) => (typeof file === 'string' ? files?.[file] : file)).filter(Boolean)
        : message.files,
    });
  }

  private previousOf(event: RtmEvent): SlackMessage | undefined {
    const previous = (event.previous_message ?? event.previous) as SlackMessage | undefined;
    if (previous && typeof previous === 'object') return previous;
    return undefined;
  }

  private original(event: RtmEvent, channel: string, ts: string): SlackMessage | undefined {
    const raw = this.api.messages.getRawMessage(channel, ts);
    return (
      this.recent.get(this.key(channel, ts)) ??
      (raw && !isDeleteEvent({ message: raw }) ? raw : undefined) ??
      this.entries.get(this.key(channel, ts))?.message ??
      this.previousOf(event)
    );
  }

  private evaded(previous: SlackMessage | undefined, original: SlackMessage | undefined): boolean {
    if (hasEvasionPadding(previous) || hasEvasionPadding(original)) return true;
    if (!previous || !original || previous === original) return false;
    const revision = (message: SlackMessage) => {
      const edited = message.edited as { ts?: string } | undefined;
      const ts = edited?.ts ?? message.ts;
      return typeof ts === 'string' && /^\d+(\.\d+)?$/.test(ts) ? ts : undefined;
    };
    const previousRevision = revision(previous);
    if (!previousRevision || previousRevision !== revision(original)) return false;
    const previousText = comparableText(previous, original);
    const originalText = comparableText(original, previous);
    return previousText !== undefined && originalText !== undefined && previousText !== originalText;
  }

  private currentUserId(): string | undefined {
    const id = this.api.redux.getRawState()?.bootData?.user_id;
    return typeof id === 'string' ? id : undefined;
  }

  private isSelf(user: string | undefined): boolean {
    const me = this.currentUserId();
    return !!user && !!me && me === user;
  }

  private skipSelf(user: string | undefined): boolean {
    return !!this.config.ignoreSelf && this.isSelf(user);
  }

  private skipAnchor(msg: SlackMessage | undefined): boolean {
    const mode = this.config.ignoreAnchors;
    if (!msg || mode === 'off') return false;
    if (!(msg.app_id || msg.bot_profile?.app_id || this.api.messages.getMessageBotId(msg))) return false;
    if (mode === 'lax') return true;
    const eventType = (msg.metadata as { event_type?: string } | undefined)?.event_type;
    return (
      (!!eventType && ANCHOR_EVENT_TYPES.has(eventType)) || (Array.isArray(msg.pinned_to) && msg.pinned_to.length > 0)
    );
  }

  private updateIgnored() {
    this.ignoredSenders.set(this.idSet(this.config.ignoreEditsFrom));
    this.ignoredChannels = this.idSet(this.config.ignoreChannels);
    if (!this.ignoredChannels.size) return;
    for (const [key, message] of this.recent) {
      if (message.channel && this.ignoredChannels.has(message.channel)) {
        this.recent.delete(key);
        this.recentEvasion.delete(key);
      }
    }
    this.images?.discardRecent(this.ignoredChannels);
  }

  private idSet(value: string | undefined): Set<string> {
    return new Set(
      (value ?? '')
        .split(',')
        .map((id: string) => id.trim())
        .filter(Boolean),
    );
  }

  private senderIdsIn(msg: SlackMessage | undefined): string[] {
    return [
      msg?.user,
      msg?.app_id,
      msg?.bot_id,
      msg?.bot_profile?.app_id,
      msg?.bot_profile?.user_id,
      msg?.bot_profile?.id,
    ].filter((id): id is string => !!id);
  }

  private skipBotEdit(...messages: (SlackMessage | undefined)[]): boolean {
    if (!messages.some((msg) => !!(msg?.bot_id || msg?.bot_profile || msg?.app_id || msg?.display_as_bot)))
      return false;
    const allowed = this.idSet(this.config.allowBotEditsFrom);
    return !messages.some((msg) => this.senderIdsIn(msg).some((id) => allowed.has(id)));
  }

  private async recordDelete(event: RtmEvent) {
    const previous = this.previousOf(event);
    const next = event.message as SlackMessage | undefined;
    const channel = channelOf(event, next ?? previous);
    const ts = tsOf(event, next ?? previous);
    if (!channel || !ts || this.ignoredChannels.has(channel)) return;
    const original = this.original(event, channel, ts);
    const user = userOf(original ?? previous, event);
    if (this.skipAnchor(original ?? previous)) return;
    if (this.skipSelf(user)) return;
    const ignored = this.ignoredSenders.matches(
      [original, previous, next, event as SlackMessage].flatMap((msg) => this.senderIdsIn(msg)),
    );
    if (ignored && ((await ignored) || !this.api.isActive() || this.ignoredChannels.has(channel))) return;

    const key = this.key(channel, ts);
    const existing = this.entries.get(key);
    const evaded = this.recentEvasion.has(key) || this.evaded(previous, original);
    if (existing?.deleted) {
      if (evaded && !existing.evaded) {
        this.setEntry(key, { ...existing, evaded: true });
        this.dirty.add(key);
        this.persist();
        this.api.redux.refresh();
      }
      return;
    }

    const message = original ? asInjected(original, channel, ts) : undefined;
    const entry: LogEntry = {
      ...(existing ?? { channel, ts, at: Date.now() }),
      channel,
      ts,
      user: existing?.user || user,
      deleted: true,
      evaded: existing?.evaded || evaded || undefined,
      message: message ?? existing?.message,
      at: Date.now(),
    };
    this.setEntry(key, entry);
    this.images?.retain(key);
    if (original) this.captureImages(key, original);
    this.dirty.add(key);
    this.cap();
    this.persist();
    this.api.redux.refresh();
  }

  private async recordEdit(event: RtmEvent) {
    const previous = this.previousOf(event);
    const next = event.message as SlackMessage | undefined;
    const channel = channelOf(event, next ?? previous);
    const ts = tsOf(event, next ?? previous);
    if (!channel || !ts || this.ignoredChannels.has(channel)) return;
    const local = this.original(event, channel, ts);
    const user = userOf(next ?? local ?? previous, event);
    const original = this.isSelf(user) && hasContent(previous) ? previous : local;
    // Metadata-only events must not erase the locally observed body.
    if (next)
      this.remember({
        ...(!hasContent(next) ? { ...original, ...next, text: original?.text, blocks: original?.blocks } : next),
        channel,
        ts,
      });
    if (this.skipSelf(user)) return;
    if (this.skipBotEdit(next, original, previous)) return;
    const ignored = this.ignoredSenders.matches(
      [next, original, previous, event as SlackMessage].flatMap((msg) => this.senderIdsIn(msg)),
    );
    if (ignored && ((await ignored) || !this.api.isActive() || this.ignoredChannels.has(channel))) return;
    const oldText = messageText(original);
    const newText = messageText(next);
    const existing = this.entries.get(this.key(channel, ts));
    const lastEdit = existing?.edits?.at(-1);
    const replay = lastEdit?.oldText === messageText(previous) && lastEdit?.newText === newText && oldText === newText;
    const evaded = this.recentEvasion.has(this.key(channel, ts)) || (!replay && this.evaded(previous, original));
    const changed = hasContent(original) && hasContent(next) && oldText !== newText;
    if (!changed && !evaded) return;

    const key = this.key(channel, ts);
    let edits = existing?.edits ? [...existing.edits] : [];
    const last = edits[edits.length - 1];
    if (changed && !(last && last.oldText === oldText && last.newText === newText))
      edits.push({ oldText: clip(oldText, MAX_EDIT_TEXT), newText: clip(newText, MAX_EDIT_TEXT) });
    edits = condense(edits);

    this.setEntry(key, {
      ...(existing ?? { channel, ts, at: Date.now() }),
      channel,
      ts,
      user: existing?.user || user,
      evaded: existing?.evaded || evaded || undefined,
      message: this.recent.get(key) ?? existing?.message,
      edits,
      at: existing?.at ?? Date.now(),
    });
    this.dirty.add(key);
    this.cap();
    this.persist();
    this.api.redux.refresh();
  }

  private forget(key: string) {
    this.restoreDismissals?.add(key);
    this.deleteEntry(key);
    this.images?.forget(key);
    this.dirty.add(key);
  }

  /** Returns whether anything was evicted. */
  private cap(): boolean {
    const gone = evictable(this.entries, this.config.retentionDays);
    for (const key of gone) this.forget(key);
    return gone.length > 0;
  }

  private persist() {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flush();
    }, 200);
  }

  private flush() {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const keys = [...this.dirty];
    this.dirty.clear();
    // Serialised: the migration in restore() can flush hundreds of keys at once.
    for (const key of keys) {
      const entry = this.entries.get(key);
      const storageKey = `${ENTRY_PREFIX}${key}`;
      this.writes = this.writes
        .then(() => (entry ? this.api.storage.set(storageKey, entry) : this.api.storage.delete(storageKey)))
        .then(
          () => {},
          (error) => console.error('[slick] MessageLogger could not persist an entry:', error),
        );
    }
  }

  private injectable(): SlackMessage[] {
    const out: SlackMessage[] = [];
    if (this.concealed()) return out;
    for (const entry of this.entries.values()) {
      if (!entry.deleted || !entry.message) continue;
      if (typeof entry.message.channel !== 'string' || typeof entry.message.ts !== 'string') continue;
      out.push(entry.message);
    }
    return withLoggedReplies(out);
  }

  private loggedThread(channel?: string, threadTs?: string): SlackMessage[] {
    if (!channel || !threadTs || this.concealed()) return [];
    const parent = this.entries.get(this.key(channel, threadTs));
    if (!parent?.deleted || !parent.message) return [];
    const replies: SlackMessage[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.deleted || !entry.message || entry.channel !== channel || entry.ts === threadTs) continue;
      if (entry.message.thread_ts === threadTs) replies.push(entry.message);
    }
    return withLoggedReplies([parent.message, ...replies.toSorted((a, b) => String(a.ts).localeCompare(String(b.ts)))]);
  }

  private patchReplies() {
    this.api.redux.patchThunk('apiCall', (untypedOriginal) => {
      const original = untypedOriginal as (request: ApiRequest, ...rest: unknown[]) => unknown;
      return (request: ApiRequest, ...rest: unknown[]) => {
        const thunk = original(request, ...rest);
        if (request?.method !== 'conversations.replies' || typeof thunk !== 'function') return thunk;
        return (...args: unknown[]) =>
          Promise.resolve((thunk as ApiThunk)(...args)).catch((error: { name?: string }) => {
            const messages =
              error?.name === 'thread_not_found' ? this.loggedThread(request.args?.channel, request.args?.ts) : [];
            if (!messages.length) throw error;
            return { ok: true, method: request.method, messages, has_more: false, unchanged_messages: [] };
          });
      };
    });
  }

  private setEntry(key: string, entry: LogEntry) {
    this.entries.set(key, entry);
    // Older archives can contain noncanonical keys or entries without a
    // channel. Keep their fallback separate from the normal keyed row path.
    if (!entry.channel || key !== this.key(entry.channel, entry.ts)) this.legacyEntries.set(key, entry);
    else this.legacyEntries.delete(key);
  }

  private deleteEntry(key: string) {
    this.entries.delete(key);
    this.legacyEntries.delete(key);
  }

  private entryFor(msg?: SlackMessage, channelId?: string): LogEntry | undefined {
    const ts = typeof msg?.ts === 'string' ? msg.ts : undefined;
    if (!ts) return;
    const channel = (typeof msg?.channel === 'string' && msg.channel) || channelId;
    if (channel) {
      const hit = this.entries.get(this.key(channel, ts));
      if (hit) return hit;
    }
    let found: LogEntry | undefined;
    const candidates = channel ? this.legacyEntries : this.entries;
    for (const entry of candidates.values()) {
      if (entry.ts !== ts) continue;
      if (channel && entry.channel && entry.channel !== channel) continue;
      if (found) return;
      found = entry;
    }
    return found;
  }

  private css(): string {
    const deleted =
      this.config.deletedStyle === 'opacity'
        ? `.slick-ml-deleted { opacity: 0.5 !important; }`
        : `.slick-ml-deleted, .slick-ml-deleted :not(.c-button, .c-button *) { color: #e01e5a !important; }`;
    return `
      ${deleted}
      .slick-ml-edited-original { display: block; padding: 4px 20px 0 0; opacity: .62; white-space: pre-wrap; word-break: break-word; }
      .slick-ml-edited-original-line { display: block; }
      .slick-ml-edited-original .p-mrkdwn_element { display: inline; }
      .slick-ml-edited-original s { text-decoration: line-through; }
      .slick-ml-edit-removed { color: #f27b9f; background: rgba(224, 30, 90, .25); text-decoration: line-through; }
      .slick-ml-edit-added { color: #75d9a5; background: rgba(46, 160, 100, .25); }
      .slick-ml-edited-marker { margin-left: 4px; font-size: .85em; opacity: .72; }
      button.slick-ml-edited-marker { padding: 0; border: 0; background: none; color: inherit; font: inherit; font-size: .85em; cursor: pointer; }
      button.slick-ml-edited-marker:hover, button.slick-ml-edited-marker:focus-visible { opacity: 1; text-decoration: underline; }
      .slick-ml-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; user-select: none; }
      .slick-ml-images { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0; }
      .slick-ml-image { display: block; max-width: 100%; width: fit-content; }
      .slick-ml-image img { display: block; max-width: min(360px, 100%); max-height: 300px; object-fit: contain; filter: grayscale(1); }
      .slick-ml-image:hover img, .slick-ml-image:focus img { filter: grayscale(0); }
    `;
  }

  /** Color and strikethrough say nothing to a screen reader, so say it in text. */
  private spoken(text: string) {
    return this.api.react.createElement('span', { className: 'slick-ml-sr' }, text);
  }

  private savedImage(image: SavedImage, className?: string) {
    const React = this.api.react;
    return React.createElement(
      'div',
      {
        className: [className, 'slick-ml-image'].filter(Boolean).join(' '),
        tabIndex: 0,
        'aria-label': `${image.name} (saved deleted image)`,
      },
      React.createElement('img', { src: image.data, alt: image.name, title: image.name }),
    );
  }

  private patchTimeline() {
    this.api.patchComponent<ListProps & { ref?: React.Ref<unknown> }>('BaseMessageList', (Original) => (props) => {
      const React = this.api.react;
      const version = this.api.redux.usePatchVersion();
      const channel = props.channelId;
      const history = channel && this.api.redux.getRawState()?.channelHistory?.[channel];
      const { timestamps, oldest, latest, reachedStart, reachedEnd, messageContainerType } = props;
      const rendered = React.useMemo(
        () =>
          timelineTimestamps(
            { channelId: channel, messageContainerType, timestamps, oldest, latest, reachedStart, reachedEnd },
            history,
            this.injectable(),
          ),
        [channel, messageContainerType, timestamps, oldest, latest, reachedStart, reachedEnd, history, version],
      );
      return React.createElement(Original, rendered === timestamps ? props : { ...props, timestamps: rendered });
    });
  }

  private patchRows() {
    // Replace the deleted-file card inside Slack's gallery, rather than adding
    // a second preview outside the message body (and its avatar gutter).
    this.api.patchComponent<{ file?: { id?: string }; className?: string }>('MessageFile', (Original) => (props) => {
      const React = this.api.react;
      const images = React.useContext(this.ImageContext);
      const image = images.find((saved) => saved.fileId && saved.fileId === props.file?.id);
      return image ? this.savedImage(image, props.className) : React.createElement(Original, props);
    });
    this.api.patchComponent<{ msg?: SlackMessage }>('MessageFiles', (Original) => (props) => {
      const React = this.api.react;
      const images = React.useContext(this.ImageContext);
      const ids = new Set(
        (Array.isArray(props.msg?.files) ? props.msg.files : []).map((file: any) =>
          typeof file === 'string' ? file : file?.id,
        ),
      );
      const extra = images.filter((image) => !image.fileId || !ids.has(image.fileId));
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Original, props),
        extra.length
          ? React.createElement(
              'div',
              { className: 'slick-ml-images', 'aria-label': 'Saved image previews' },
              extra.map((image, index) =>
                React.createElement(React.Fragment, { key: image.fileId ?? index }, this.savedImage(image)),
              ),
            )
          : null,
      );
    });
    for (const name of ROW_COMPONENTS) {
      this.api.patchComponent<RowProps>(name, (Original) => (props) => this.renderRow(Original, props));
    }
    for (const name of ['Blocks', 'MessageText'] as const) {
      this.api.patchComponent<{ msg?: SlackMessage }>(name, (Original) => (props) => {
        const React = this.api.react;
        const edit = React.useContext(this.EditContext);
        if (!edit || props.msg?.ts !== edit.ts || (name === 'Blocks') !== edit.blocks)
          return React.createElement(Original, props);
        return React.createElement(
          React.Fragment,
          null,
          edit.deleted ? this.spoken('Deleted message: ') : null,
          edit.edits.length
            ? React.createElement(this.EditHistory, {
                id: edit.id,
                edits: edit.edits,
                originalOnly: edit.originalOnly,
              })
            : null,
          React.createElement(Original, props),
        );
      });
    }
    this.rowTimer = setTimeout(() => {
      if (this.api.signal.aborted || this.seenRow) return;
      this.log(
        `${ROW_COMPONENTS.join(' / ')} never rendered; deleted/edited styling may be inert. Dump [...__slickRenderedComponents.keys()]`,
      );
    }, 20_000);
  }

  private renderRow(Original: ComponentType<RowProps>, props: RowProps) {
    const React = this.api.react;
    const version = this.api.redux.usePatchVersion();
    const msg = props.msg ?? props.message;
    const entry = React.useMemo(() => this.entryFor(msg, props.channelId), [msg, props.channelId, version]);
    React.useEffect(() => {
      const channel = (typeof msg?.channel === 'string' && msg.channel) || props.channelId;
      if (msg?.ts && channel && !entry?.deleted && !this.ignoredChannels.has(channel))
        this.remember({ ...(this.api.messages.getRawMessage(channel, msg.ts) ?? msg), channel, ts: msg.ts });
    }, [msg, props.channelId, entry?.deleted]);
    this.seenRow = true;
    const edits = visibleEdits(entry?.edits);
    if (this.concealed() || !entry || (!entry.deleted && !edits.length && !entry.evaded))
      return React.createElement(Original, props);

    const classes = [props.className, entry.deleted && 'slick-ml-deleted', edits.length && 'slick-ml-edited']
      .filter(Boolean)
      .join(' ');

    // Dismiss actions live in the overflow menu; inline they read as message body.
    const images = entry.deleted ? (this.images?.get(this.key(entry.channel, entry.ts)) ?? []) : [];
    // Older archives predate file IDs. Match them to the stored file order
    // when every file has a preview; leave known non-images alone.
    const files = Array.isArray(msg?.files)
      ? msg.files
      : Array.isArray(entry.message?.files)
        ? entry.message.files
        : [];
    const mapped = images.map((image, index) => {
      if (image.fileId || files.length !== images.length) return image;
      const file = files[index];
      const fileId = typeof file === 'string' ? file : file?.id;
      const info = typeof file === 'string' ? this.api.redux.getRawState()?.files?.[file] : file;
      if (typeof info?.mimetype === 'string' && !/^image\/(png|jpeg|gif|webp)$/i.test(info.mimetype)) return image;
      return typeof fileId === 'string' ? { ...image, fileId } : image;
    });
    // Archived RTM payloads contain file objects; Slack's row expects IDs.
    // Passing the objects through makes the gallery look up '[object Object]'.
    const restored =
      entry.deleted && msg && files.length
        ? { ...msg, files: files.map((file) => (typeof file === 'string' ? file : file?.id)).filter(Boolean) }
        : msg;
    const rowProps =
      restored !== msg ? { ...props, ...(props.msg ? { msg: restored } : { message: restored }) } : props;
    const blocks = Array.isArray(msg?.blocks) && msg.blocks.length > 0;
    const row = React.createElement(
      this.ImageContext.Provider,
      { value: mapped },
      React.createElement(
        'div',
        { className: classes || undefined },
        // File-only messages have no body to carry the label.
        entry.deleted && !blocks && !msg?.text ? this.spoken('Deleted message: ') : null,
        React.createElement(Original, rowProps),
      ),
    );
    if ((!edits.length && !entry.evaded && !entry.deleted) || !msg?.ts) return row;
    return React.createElement(
      this.EditContext.Provider,
      {
        value: {
          id: this.key(entry.channel, entry.ts),
          ts: msg.ts,
          edits,
          originalOnly: entry.originalOnly,
          blocks,
          evaded: entry.evaded,
          deleted: entry.deleted,
        },
      },
      row,
    );
  }

  private patchMenu() {
    this.api.menu.addMessageActions(({ channelId, ts }) => {
      const entry = channelId && ts ? this.entries.get(this.key(channelId, ts)) : undefined;
      if (!entry || this.concealed()) return [];
      const total = entry.edits?.length ?? 0;
      const shown = visibleEdits(entry.edits).length;
      const originalOnly = !!entry.originalOnly && shown > 0;
      return [
        ...(total && !originalOnly
          ? [
              {
                id: 'slick_ml_original_only',
                name: 'Show original only',
                onSelect: () => this.setEditView(entry, 'original'),
              },
            ]
          : []),
        ...(shown
          ? [
              {
                id: 'slick_ml_hide_edits',
                name: 'Hide edit history',
                onSelect: () => this.setEditView(entry, 'hidden'),
              },
            ]
          : []),
        ...(shown < total || originalOnly
          ? [{ id: 'slick_ml_show_edits', name: 'Show edit history', onSelect: () => this.setEditView(entry, 'full') }]
          : []),
        ...(entry.deleted
          ? [{ id: 'slick_ml_accept_delete', name: 'Accept deletion', onSelect: () => this.acceptDelete(entry) }]
          : []),
      ];
    });
  }

  private setEditView(entry: LogEntry, view: EditView) {
    const key = this.key(entry.channel, entry.ts);
    const current = this.entries.get(key);
    if (!current) return;
    this.restoreEditViews?.set(key, view);
    this.setEntry(key, withEditView(current, view));
    this.dirty.add(key);
    this.persist();
    this.api.redux.refresh();
  }

  private acceptDelete(entry: LogEntry) {
    this.forget(this.key(entry.channel, entry.ts));
    this.persist();
    this.api.redux.refresh();
  }

  private readonly EditHistory = ({
    id,
    edits,
    originalOnly,
  }: {
    id: string;
    edits: Edit[];
    originalOnly?: boolean;
  }) => {
    const React = this.api.react;
    const [expanded, setExpanded] = React.useState(() => this.expanded.has(id));
    if (originalOnly)
      return React.createElement(
        'span',
        { className: 'slick-ml-edited-original' },
        React.createElement(
          'span',
          { className: 'slick-ml-edited-original-line' },
          this.spoken('Before editing: '),
          this.editText(edits[0]!.oldText),
          React.createElement('span', { className: 'slick-ml-edited-marker' }, '(original)'),
        ),
        this.spoken('Current message: '),
      );
    const toggle = (event: { stopPropagation(): void }) => {
      event.stopPropagation();
      if (expanded) this.expanded.delete(id);
      else this.expanded.add(id);
      setExpanded(!expanded);
    };
    const marker = (label: string, onClick?: typeof toggle) =>
      React.createElement(
        onClick ? 'button' : 'span',
        onClick
          ? { type: 'button', className: 'slick-ml-edited-marker', onClick, 'aria-expanded': expanded }
          : { className: 'slick-ml-edited-marker' },
        label,
      );
    const collapsible = this.config.collapseEdits && edits.length > 1;
    const lines = collapsible && !expanded ? [{ oldText: edits[0]!.oldText, newText: edits.at(-1)!.newText }] : edits;
    return React.createElement(
      'span',
      { className: 'slick-ml-edited-original' },
      lines.map((edit, index) =>
        React.createElement(
          'span',
          { className: 'slick-ml-edited-original-line', key: index },
          this.editLine(edit),
          collapsible && !expanded ? marker(`(${edits.length} edits)`, toggle) : marker('(edited)'),
          collapsible && expanded && index === lines.length - 1 ? marker('(collapse)', toggle) : null,
        ),
      ),
      this.spoken('Current message: '),
    );
  };

  private editText(text: string) {
    const codec = tokenCodec();
    return this.renderTokens(codec.decode(codec.encode(text || '(empty message)')));
  }

  private renderTokens(parts: ReturnType<ReturnType<typeof tokenCodec>['decode']>) {
    const React = this.api.react;
    const { MrkdwnElement } = this.api.elements;
    return parts.map((part, i) =>
      typeof part === 'string' ? part : React.createElement(MrkdwnElement, { key: i, text: part.token }),
    );
  }

  private editLine(edit: Pick<Edit, 'oldText' | 'newText'>) {
    const React = this.api.react;
    // A word diff reads as old and new run together, so speak the old text whole.
    return React.createElement(
      React.Fragment,
      null,
      this.spoken(`Before editing: ${unescapeText(edit.oldText) || '(empty message)'} `),
      React.createElement('span', { 'aria-hidden': true }, this.editDiff(edit)),
    );
  }

  private editDiff(edit: Pick<Edit, 'oldText' | 'newText'>) {
    const React = this.api.react;
    if (this.config.editDisplay === 'original') return React.createElement('s', null, this.editText(edit.oldText));
    const codec = tokenCodec();
    const oldText = codec.encode(edit.oldText);
    const newText = codec.encode(edit.newText);
    return (
      diffWordsWithSpace(oldText, newText, { maxEditLength: 500 }) ?? [
        { value: oldText, removed: true },
        { value: newText, added: true },
      ]
    ).map((part, i) =>
      React.createElement(
        'span',
        {
          key: i,
          className: part.added ? 'slick-ml-edit-added' : part.removed ? 'slick-ml-edit-removed' : undefined,
        },
        this.renderTokens(codec.decode(part.value)),
      ),
    );
  }
}
