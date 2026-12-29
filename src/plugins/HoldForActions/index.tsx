// Wraps the toolbar's own MessageActions and renders it only while the key is
// held, so hovering mounts nothing. Popovers opened from it report through
// onPopoverOpen/onPopoverClose, which keeps it mounted until they close.

import { SlickPlugin } from '$slick';
import type { ToolbarProps as SlackToolbarProps } from '../../app/api/menu.tsx';
import { ToolbarEditor, type EditorHost } from './editor.tsx';
import {
  type Action,
  discoverButtons,
  isKeyHeld,
  keyLabel,
  mergeConfig,
  planToolbar,
  resetConfig,
  resolveHoldKey,
  THREAD_CONTAINERS,
  type ToolbarConfig,
} from './helpers.ts';
import * as meta from './meta.ts';

type ToolbarProps = Omit<SlackToolbarProps, 'actionsForButtons'> & {
  actionsForButtons?: Action[];
  showQuickReactions?: boolean;
  hasKeyboardFocus?: boolean;
  renderOffscreen?: boolean;
  actionContainerClassName?: string;
  onPopoverOpen?: () => void;
  onPopoverClose?: (event?: unknown) => void;
};

const STORAGE_KEY = 'toolbar';
const NO_MORE_CLASS = 'slick-hfa-no-more';

export default class HoldForActions extends SlickPlugin<typeof meta.settings> implements EditorHost {
  static readonly requiredAPIs = ['elements', 'menu', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['key', 'threadsOnly'];

  private readonly held = new this.api.Store(false);
  private readonly threadsOnly = new this.api.Store(false);
  readonly keyName = new this.api.Store('Shift');
  get Icon() {
    return this.api.elements.SvgIcon;
  }
  store!: EditorHost['store'] & { set(value: ToolbarConfig): void };
  private writes: Promise<unknown> = Promise.resolve();
  private readonly recent = new Map<string, Action[]>();

  update(next: ToolbarConfig): void {
    const merged = mergeConfig(next);
    this.store.set(merged);
    this.writes = this.writes
      .then(async () => {
        if (!(await this.api.storage.set(STORAGE_KEY, merged))) this.log('could not save toolbar config');
      })
      .catch((error) => this.log(`could not save toolbar config: ${String(error)}`));
  }

  reset(): void {
    this.update(resetConfig(this.store.get(), this.recent.values()));
  }

  async start() {
    const stored = await this.api.storage.get<unknown>(STORAGE_KEY, undefined);
    if (!this.api.isActive()) return;
    this.store = new this.api.Store(mergeConfig(stored));
    this.threadsOnly.set(this.config.threadsOnly === true);
    this.keyName.set(keyLabel(resolveHoldKey(this.config.key)));

    this.api.setStyle(`
      .${NO_MORE_CLASS} [data-qa="more_message_actions"] { display: none !important; }
      .slick-hfa-editor { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; }
      .slick-hfa-hint { margin: 0; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; }
      .slick-hfa-label { margin-top: 6px; font-weight: 700; font-size: 13px; }
      .slick-hfa-toolbar, .slick-hfa-tray { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; align-self: flex-start;
        min-height: 36px; padding: 2px; border-radius: 8px; border: 1px solid var(--dt_color-otl-ter);
        background: var(--dt_color-base-pry, #fff); }
      .slick-hfa-toolbar--preview { opacity: .85; }
      .slick-hfa-tray { align-self: stretch; border-style: dashed; background: transparent; }
      .slick-hfa-tray--active { border-color: var(--dt_color-content-hgl-1, #1d9bd1); }
      .slick-hfa-tray .slick-hfa-tile { opacity: .6; }
      .slick-hfa-tile { position: relative; display: inline-flex; align-items: center; justify-content: center;
        width: 32px; height: 32px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: inherit;
        cursor: grab; touch-action: none; user-select: none; }
      span.slick-hfa-tile { cursor: default; }
      button.slick-hfa-tile:hover { background: var(--dt_color-surf-pry-hover, #8882); }
      .slick-hfa-tile:focus-visible { outline: 2px solid var(--dt_color-content-hgl-1, #1d9bd1); outline-offset: -2px; }
      .slick-hfa-tile--always { background: color-mix(in srgb, var(--dt_color-content-hgl-1, #1d9bd1) 22%, transparent); }
      .slick-hfa-tile--always::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 6px; height: 6px;
        border-radius: 50%; background: var(--dt_color-content-hgl-1, #1d9bd1); }
      span.slick-hfa-tile--always { background: transparent; }
      span.slick-hfa-tile--always::after { display: none; }
      .slick-hfa-tile--dragging { opacity: .35; }
      .slick-hfa-tile-text { font-weight: 700; text-transform: uppercase; }
      .slick-hfa-empty { padding: 0 10px; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; }
      .slick-hfa-announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      .slick-hfa-reset { align-self: flex-start; margin-top: 4px; padding: 6px 12px; border-radius: 6px; cursor: pointer;
        border: 1px solid var(--dt_color-otl-ter); background: transparent; color: inherit; }
    `);
    this.api.settings.panel(() => <ToolbarEditor plugin={this} />);

    this.watchDocument(document);
    this.api.onDocument((doc) => this.watchDocument(doc));

    this.api.patchComponent<ToolbarProps>(
      {
        displayName: 'MessageActions',
        filter: (type: any) => typeof type?.prototype?.renderMessageActions === 'function',
      },
      (Original) => (props) => {
        const held = this.held.use();
        const threadsOnly = this.threadsOnly.use();
        const config = this.store.use();
        this.api.redux.usePatchVersion();
        const [popover, setPopover] = React.useState(false);
        const latest = React.useRef(props);
        latest.current = props;
        const handlers = React.useMemo(
          () => ({
            open: () => {
              setPopover(true);
              latest.current.onPopoverOpen?.();
            },
            close: (event?: unknown) => {
              setPopover(false);
              latest.current.onPopoverClose?.(event);
            },
          }),
          [],
        );

        if (props.persistActions) return <Original {...props} />;
        const scoped = !threadsOnly || THREAD_CONTAINERS.includes(props.messageContainerType ?? '');
        const revealed = held || popover || !scoped;
        const actions = this.toolbarActions(props);
        const plan = planToolbar(config, actions, revealed);
        if (actions) this.recent.set(props.messageContainerType ?? '', actions);
        if (discoverButtons(config, actions) !== config)
          queueMicrotask(() => {
            if (!this.api.isActive() || latest.current !== props) return;
            const current = this.store.get();
            const next = discoverButtons(current, actions);
            if (next !== current) this.update(next);
          });
        // contextual shortcuts bind only while mounted, so keyboard focus keeps it offscreen like stock
        if (plan.empty && !props.hasKeyboardFocus) return null;
        if (plan.empty)
          return <Original {...props} renderOffscreen onPopoverOpen={handlers.open} onPopoverClose={handlers.close} />;
        return (
          <Original
            {...props}
            actionsForButtons={plan.actions}
            slickToolbarHandled
            showQuickReactions={props.showQuickReactions !== false && plan.quickReactions}
            actionContainerClassName={
              plan.more ? props.actionContainerClassName : [props.actionContainerClassName, NO_MORE_CLASS].join(' ')
            }
            onPopoverOpen={handlers.open}
            onPopoverClose={handlers.close}
          />
        );
      },
    );
  }

  private toolbarActions(props: ToolbarProps): Action[] | undefined {
    return this.api.menu.withToolbarActions(props) as Action[] | undefined;
  }

  onSettingsChange(): void {
    this.threadsOnly.set(this.config.threadsOnly === true);
    this.keyName.set(keyLabel(resolveHoldKey(this.config.key)));
    this.held.set(false);
  }

  private watchDocument(doc: Document): void {
    const win = doc.defaultView;
    if (!win) return;
    const sync = (event: KeyboardEvent | PointerEvent) => {
      const next = isKeyHeld(event, resolveHoldKey(this.config.key));
      if (next !== this.held.get()) this.held.set(next);
    };
    const release = () => {
      if (this.held.get()) this.held.set(false);
    };
    const signal = this.api.signal;
    win.addEventListener('keydown', sync, { capture: true, signal });
    win.addEventListener('keyup', sync, { capture: true, signal });
    win.addEventListener('pointermove', sync, { capture: true, passive: true, signal });
    win.addEventListener('pointerdown', sync, { capture: true, passive: true, signal });
    win.addEventListener('blur', release, { signal });
    doc.addEventListener('visibilitychange', () => doc.hidden && release(), { signal });
  }
}
