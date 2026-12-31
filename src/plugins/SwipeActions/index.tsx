import { SlickPlugin } from '$slick';
import {
  actionLabel,
  actionLook,
  activityMenuEntries,
  type Catalog,
  type CatalogEntry,
  coerceCatalog,
  findTemplateItem,
  hoverEntries,
  isActivityTemplate,
  mergeEntries,
  messageMenuEntries,
  parseAction,
  type Surface,
} from './actions.ts';
import { type ActionSetting, EDITOR_CSS, type EditorHost, SwipeEditor, type Values } from './editor.tsx';
import { createSwipeEngine, DEFAULT_TUNING, type Side, type Sides, type Tuning } from './engine.ts';
import * as meta from './meta.ts';
import { REVEAL_CSS, Reveal, rowContent } from './reveal.ts';

type Store<T> = { get(): T; set(value: T): void; use(): T };
type Fiber = { memoizedProps?: Record<string, any> | null; return?: Fiber | null };
type MessageHandler = (
  event: Event,
  action: Record<string, unknown>,
  context: Record<string, unknown>,
  dispatch: unknown,
) => unknown;
type MessageContext = {
  channelId: string;
  ts: string;
  threadTs?: string;
  rollup?: unknown;
  messageContainerType: string;
  viewContext: string;
};
type MenuProps = {
  actions?: unknown;
  channelId?: string;
  ts?: string;
  threadTs?: string;
  autoClogProps?: { uiComponentName?: string };
};
type TemplateProps = { template?: unknown };

const ACTION_KEYS: ActionSetting[] = [
  'channelRight',
  'channelLeft',
  'threadRight',
  'threadLeft',
  'activityRight',
  'activityLeft',
];
const ROW = '.c-virtual_list__item';
const ACTIVITY_LIST = '.p-activity_ia4_list';
const HOVER_BUTTONS = '[class*="activity_row_content__actions__"] button';
const MESSAGE_VIEWS = '.p-message_pane, .p-unreads_view';
const KIT_BG = '.c-message_kit__background';
const THREAD_PANES = '[data-qa="threads_flexpane"], .p-threads_flexpane, .p-threads_view';
const CATALOG_KEY = 'catalog';
const FIBER_HOPS = 80;

function inHorizontalScroller(from: Element, stop: Element): boolean {
  const win = from.ownerDocument.defaultView;
  if (!win) return false;
  for (let el: Element | null = from; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflow = win.getComputedStyle(el).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
  }
  return false;
}

export default class SwipeActions extends SlickPlugin<typeof meta.settings> implements EditorHost {
  static readonly requiredAPIs = ['redux', 'menu'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = [...ACTION_KEYS, 'threshold', 'runAt', 'flick', 'haptics', 'direction'];

  catalog!: Store<Catalog>;
  values!: Store<Values>;
  private tuning: Tuning = DEFAULT_TUNING;
  private reveal = new Reveal(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  private engines = new Set<{ dispose(): void }>();
  private handler: MessageHandler | undefined;
  private writes: Promise<unknown> = Promise.resolve();
  private hoverScan = false;

  start(): void {
    this.catalog = new this.api.Store<Catalog>(coerceCatalog(undefined));
    this.values = new this.api.Store<Values>(this.readValues());
    this.tuning = this.readTuning();
    this.api.setStyle(REVEAL_CSS + EDITOR_CSS);
    this.api.settings.panel(() => <SwipeEditor host={this} />);
    this.watchDocument(document);
    this.api.onDocument((doc) => this.watchDocument(doc));
    this.discoverMenus();
    this.writes = this.loadCatalog().catch((error) => this.log(`could not load actions: ${String(error)}`));
  }

  stop(): void {
    for (const engine of this.engines) engine.dispose();
    this.engines.clear();
    this.reveal.dispose();
  }

  onSettingsChange(): void {
    this.tuning = this.readTuning();
    this.values.set(this.readValues());
  }

  setAction(key: ActionSetting, value: string): void {
    const before = this.values.get()[key];
    this.values.set({ ...this.values.get(), [key]: value });
    const undo = () => {
      this.log(`could not save ${key}`);
      if (this.api.isActive() && this.values.get()[key] === value)
        this.values.set({ ...this.values.get(), [key]: before });
    };
    this.api.settings.set(key, value).then((saved) => saved || undo(), undo);
  }

  private readValues(): Values {
    const values = {} as Values;
    for (const key of ACTION_KEYS) values[key] = typeof this.config[key] === 'string' ? this.config[key] : '';
    return values;
  }

  private readTuning(): Tuning {
    const threshold = Number(this.config.threshold) || DEFAULT_TUNING.thresholdPx;
    return {
      ...DEFAULT_TUNING,
      thresholdPx: threshold,
      maxTravelPx: Math.max(DEFAULT_TUNING.maxTravelPx, threshold + 60),
      commit: this.config.runAt === 'threshold' ? 'threshold' : 'release',
      flingVelocity: this.config.flick === false ? 0 : DEFAULT_TUNING.flingVelocity,
      haptic: this.config.haptics !== false,
      direction: this.config.direction === 'reversed' ? 'reversed' : 'natural',
    };
  }

  private async loadCatalog(): Promise<void> {
    const stored = await this.api.storage.get<unknown>(CATALOG_KEY, undefined);
    if (!this.api.isActive()) return;
    const found = this.catalog.get();
    let merged = coerceCatalog(stored);
    for (const kind of ['message', 'activity'] as const) merged = mergeEntries(merged, kind, found[kind]);
    this.catalog.set(merged);
  }

  private discoverMenus(): void {
    this.api.patchComponent<MenuProps>('MAMenu', (Original) => (props) => {
      if (props.autoClogProps?.uiComponentName === 'message_actions_menu') {
        const custom = this.api.menu
          .getMessageActions(props)
          .map((action): CatalogEntry => ({ key: `msg:${action.id}`, name: action.name }));
        this.remember('message', [...messageMenuEntries(props.actions), ...custom]);
      }
      return <Original {...props} />;
    });
    this.api.patchComponent<TemplateProps>('MenuFromTemplate', (Original) => (props) => {
      if (isActivityTemplate(props.template)) this.remember('activity', activityMenuEntries(props.template));
      return <Original {...props} />;
    });
    // Every Activity row renders its hover toolbar, hidden until hovered.
    this.api.patchComponent('ActivityRowContentActions', (Original) => (props) => {
      this.scanHoverButtons();
      return <Original {...props} />;
    });
  }

  private scanHoverButtons(): void {
    if (this.hoverScan) return;
    this.hoverScan = true;
    window.setTimeout(() => {
      this.hoverScan = false;
      if (!this.api.isActive()) return;
      const buttons = [...document.querySelectorAll(`${ACTIVITY_LIST} ${HOVER_BUTTONS}`)].map((button) => ({
        icon: button.querySelector('svg[data-qa]')?.getAttribute('data-qa') ?? '',
        label: button.getAttribute('aria-label') ?? '',
      }));
      this.remember('activity', hoverEntries(buttons));
    }, 500);
  }

  private remember(kind: keyof Catalog, found: CatalogEntry[]): void {
    const current = this.catalog.get();
    if (mergeEntries(current, kind, found) === current) return;
    // Menus call this while rendering; the store update and the save wait until after.
    queueMicrotask(() => {
      if (!this.api.isActive()) return;
      const before = this.catalog.get();
      const next = mergeEntries(before, kind, found);
      if (next === before) return;
      this.catalog.set(next);
      this.writes = this.writes
        .then(async () => {
          if (!(await this.api.storage.set(CATALOG_KEY, this.catalog.get()))) this.log('could not save actions');
        })
        .catch((error) => this.log(`could not save actions: ${String(error)}`));
    });
  }

  private watchDocument(doc: Document): void {
    const win = doc.defaultView;
    if (!win) return;
    const engine = createSwipeEngine({
      tuning: () => this.tuning,
      findRow: (target) => this.findRow(target),
      sides: (row) => this.sides(row),
      haptic: () => win.navigator.vibrate?.(1),
      onStart: (row) => this.reveal.start(row),
      onMove: (row, state) => {
        const value = this.actionFor(row, state.side);
        this.reveal.move(
          row,
          state.offset,
          state.side,
          state.progress,
          state.armed !== 0,
          actionLook(value),
          actionLabel(value, this.catalog.get()),
        );
      },
      onCommit: (row, side) => this.run(row, side),
      onEnd: (row) => this.reveal.end(row),
      now: () => win.performance.now(),
      setTimer: (run, ms) => win.setTimeout(run, ms),
      clearTimer: (id) => win.clearTimeout(id as number),
    });
    this.engines.add(engine);

    const ac = new AbortController();
    const cleanup = () => {
      ac.abort();
      engine.dispose();
      this.engines.delete(engine);
      this.api.signal.removeEventListener('abort', cleanup);
    };
    this.api.signal.addEventListener('abort', cleanup, { once: true });
    const { signal } = ac;
    doc.addEventListener('wheel', engine.onWheel, { capture: true, passive: false, signal });
    win.addEventListener('blur', () => engine.cancel(), { signal });
    win.addEventListener('pagehide', cleanup, { once: true, signal });
  }

  private surfaceOf(row: Element): Surface | null {
    if (row.closest(ACTIVITY_LIST)) return row.querySelector('.c-message_kit__hover') ? 'activity' : null;
    if (!row.querySelector(KIT_BG)) return null;
    if (row.closest(THREAD_PANES)) return 'thread';
    return row.closest(MESSAGE_VIEWS) ? 'channel' : null;
  }

  private findRow(target: EventTarget | null): HTMLElement | null {
    // Pop-out windows have their own Element, so instanceof checks miss their nodes.
    const node = target as Element | null;
    const row = node?.nodeType === 1 ? node.closest<HTMLElement>(ROW) : null;
    if (!row || !this.surfaceOf(row)) return null;
    return inHorizontalScroller(node as Element, row) ? null : row;
  }

  private actionFor(row: Element, side: Side): string {
    const surface = this.surfaceOf(row);
    if (!surface) return '';
    return this.values.get()[`${surface}${side === 1 ? 'Right' : 'Left'}`] ?? '';
  }

  private sides(row: Element): Sides {
    return {
      1: parseAction(this.actionFor(row, 1)).kind !== 'none',
      [-1]: parseAction(this.actionFor(row, -1)).kind !== 'none',
    };
  }

  private run(row: HTMLElement, side: Side): void {
    const action = parseAction(this.actionFor(row, side));
    if (action.kind === 'none') return;
    const win = row.ownerDocument.defaultView ?? window;
    const box = row.getBoundingClientRect();
    const bounds = {
      top: box.top,
      bottom: box.bottom,
      left: box.left,
      right: box.right,
      width: box.width,
      height: box.height,
      x: box.x,
      y: box.y,
    };
    const event = new win.MouseEvent('click', {
      view: win,
      bubbles: true,
      cancelable: true,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    });
    const fail = (error: unknown) => this.log(`swipe action failed: ${String(error)}`);

    if (action.kind === 'hover') {
      const button = [...row.querySelectorAll<HTMLElement>(HOVER_BUTTONS)].find(
        (el) => el.querySelector('svg[data-qa]')?.getAttribute('data-qa') === action.icon,
      );
      if (!button) return this.log(`no "${action.icon}" button on this Activity item`);
      button.click();
      return;
    }

    if (action.kind === 'activity') {
      const item = this.findProps(row, (props) => props.activityItem && typeof props.activityItem === 'object');
      if (!item) return this.log('no Activity item under the swipe');
      this.runActivity(item.activityItem, action.key, event).catch(fail);
      return;
    }

    const context = this.messageContext(row);
    if (!context) return this.log('no message under the swipe');
    try {
      if (action.kind === 'react') {
        const key = `message-${context.ts}-${context.channelId}`;
        this.api.redux.dispatchThunk('changeReactionFromUserAction', { key, name: action.emoji }).catch(fail);
        return;
      }
      if (action.kind === 'message') {
        const custom = this.api.menu.getMessageActions(context).find((item) => item.id === action.id);
        if (custom) return custom.onSelect();
      }
      const handle = this.messageHandler();
      const store = this.api.redux.getStore();
      if (!handle || !store) return this.log("couldn't find Slack's message action handler");
      const descriptor = action.kind === 'app' ? { id: action.id, appId: action.appId } : { id: action.id };
      const result = handle(
        event,
        descriptor,
        { ...context, targetBounds: bounds, focusMessageInput: true },
        store.dispatch,
      );
      if (result instanceof Promise) result.catch(fail);
    } catch (error) {
      fail(error);
    }
  }

  private async runActivity(item: Record<string, any>, key: string, event: Event): Promise<void> {
    const redux = this.api.redux;
    const template = item.channelId
      ? await redux.dispatchThunk('getActivityItemMenuTemplate', {
          origin: 'context_menu',
          channelId: item.channelId,
          ts: item.messageTs || item.ts,
          threadTs: item.threadTs,
          activityItem: item,
          isPeekMode: false,
          maybeClosePeek: () => {},
        })
      : await redux.dispatchThunk('getNonChannelActivityItemMenuTemplate', {
          activityItem: item,
          isDmTab: false,
          isPeekMode: false,
        });
    const entry = findTemplateItem(template, key);
    if (typeof entry?.click !== 'function') return this.log(`"${key}" isn't in this Activity item's menu`);
    await entry.click(event);
  }

  private messageHandler(): MessageHandler | undefined {
    this.handler ??= this.api.getExport<MessageHandler>(
      (value): value is MessageHandler => typeof value === 'function' && value.name === 'handle_message_actions',
    );
    return this.handler;
  }

  private findProps(row: HTMLElement, test: (props: Record<string, any>) => unknown): Record<string, any> | null {
    let start: Element | null = rowContent(row);
    while (start?.firstElementChild) start = start.firstElementChild;
    let fiber: Fiber | null | undefined = start ? this.api.getFiberFromNode(start) : null;
    for (let hops = 0; fiber && hops < FIBER_HOPS; hops++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props && typeof props === 'object' && test(props)) return props;
    }
    return null;
  }

  private messageContext(row: HTMLElement): MessageContext | null {
    const start = row.querySelector(KIT_BG);
    let fiber: Fiber | null | undefined = start ? this.api.getFiberFromNode(start) : null;
    let message: Record<string, any> | undefined;
    let containerType: string | undefined;
    for (let hops = 0; fiber && hops < FIBER_HOPS && !(message && containerType); hops++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (!props || typeof props !== 'object') continue;
      if (!containerType && typeof props.messageContainerType === 'string') containerType = props.messageContainerType;
      if (!message && typeof props.channelId === 'string' && typeof props.ts === 'string') message = props;
    }
    if (!message) return null;
    const { channelId, ts } = message;
    const stored = this.api.redux.getStore()?.getState()?.messages?.[channelId]?.[ts];
    const thread = this.surfaceOf(row) === 'thread';
    const viewContext =
      typeof message.viewContext === 'string'
        ? message.viewContext
        : (containerType ?? (thread ? 'Thread' : 'Channel'));
    return {
      channelId,
      ts,
      threadTs: message.threadTs ?? stored?.thread_ts,
      rollup: message.rollup,
      messageContainerType: containerType ?? viewContext,
      viewContext,
    };
  }
}
