// Wraps the toolbar's own MessageActions and renders it only while the key is
// held, so hovering mounts nothing. Popovers opened from it report through
// onPopoverOpen/onPopoverClose, which keeps it mounted until they close.

import { SlickPlugin } from '$slick';
import { ToolbarEditor, type EditorHost } from './editor.tsx';
import {
  type Action,
  defaultConfig,
  discoverButtons,
  isKeyHeld,
  mergeConfig,
  planToolbar,
  resolveHoldKey,
  THREAD_CONTAINERS,
  type ToolbarConfig,
} from './helpers.ts';
import * as meta from './meta.ts';

type ToolbarProps = {
  actionsForButtons?: Action[];
  showQuickReactions?: boolean;
  hasKeyboardFocus?: boolean;
  renderOffscreen?: boolean;
  persistActions?: boolean;
  messageContainerType?: string;
  actionContainerClassName?: string;
  onPopoverOpen?: () => void;
  onPopoverClose?: (event?: unknown) => void;
};

const STORAGE_KEY = 'toolbar';
const NO_MORE_CLASS = 'slick-hfa-no-more';

export default class HoldForActions extends SlickPlugin<typeof meta.settings> implements EditorHost {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['key', 'threadsOnly'];

  private readonly held = new this.api.Store(false);
  private readonly threadsOnly = new this.api.Store(false);
  store!: EditorHost['store'] & { set(value: ToolbarConfig): void };
  private writes: Promise<unknown> = Promise.resolve();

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
    this.update(defaultConfig());
  }

  async start() {
    const stored = await this.api.storage.get<unknown>(STORAGE_KEY, undefined);
    if (!this.api.isActive()) return;
    this.store = new this.api.Store(mergeConfig(stored));
    this.threadsOnly.set(this.config.threadsOnly === true);

    this.api.setStyle(`
      .${NO_MORE_CLASS} [data-qa="more_message_actions"] { display: none !important; }
      .slick-hfa-editor { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; }
      .slick-hfa-hint { margin: 0 0 4px; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; }
      .slick-hfa-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px;
        border: 1px solid var(--dt_color-otl-ter); background: var(--dt_color-base-sec, #f8f8f8); }
      .slick-hfa-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .slick-hfa-order { display: inline-flex; flex: none; width: 52px; }
      .slick-hfa-order button { border: 0; background: transparent; color: inherit; border-radius: 4px; padding: 4px; cursor: pointer; }
      .slick-hfa-order button:hover { background: var(--dt_color-surf-pry-hover, #8882); }
      .slick-hfa-order button:disabled { opacity: .3; cursor: default; }
      .slick-hfa-mode { padding: 4px 8px; border-radius: 6px; cursor: pointer; border: 1px solid var(--dt_color-otl-ter);
        background: var(--dt_color-base-pry, #fff); color: inherit; }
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
        const plan = planToolbar(config, props.actionsForButtons, revealed);
        if (discoverButtons(config, props.actionsForButtons) !== config)
          queueMicrotask(() => {
            if (!this.api.isActive()) return;
            const current = this.store.get();
            const next = discoverButtons(current, latest.current.actionsForButtons);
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

  onSettingsChange(): void {
    this.threadsOnly.set(this.config.threadsOnly === true);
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
