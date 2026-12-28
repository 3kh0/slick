import { SlickPlugin } from '$slick';
import type { MessageMenuContext, ToolbarAction, ToolbarProps as SlackToolbarProps } from '../../app/api/menu.tsx';
import {
  type ActionDescriptor,
  isDeleteAction,
  isModifierHeld,
  isOwnMessage,
  type ModifierEvent,
  type Rollup,
  resolveModifier,
  rollupTimestamps,
} from './helpers.ts';
import * as meta from './meta.ts';

type MenuContext = { channelId?: string; ts?: string; rollup?: Rollup };
type SelectAction = (event: ModifierEvent | undefined, action: ActionDescriptor, ...rest: MenuContext[]) => unknown;
type MenuProps = MenuContext & {
  onSelectAction?: SelectAction;
  onTriggerClose?: (event?: unknown) => void;
};
type DeleteTarget = { channelId: string; ts: string; rollup?: Rollup };

const QUICK_DELETE_ACTION = 'slick_shift_delete';
const QUICK_DELETE_CSS =
  'button[data-qa="slick_shift_delete"], button[data-qa="slick_shift_delete"] svg, button[data-qa="slick_shift_delete"] path { color: var(--dt_color-content-imp) !important; } ' +
  'button[data-qa="slick_shift_delete"] path { fill: var(--dt_color-content-imp) !important; }';

export default class ShiftDelete extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['members', 'menu', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['key'] as const;

  private readonly held = new this.api.Store(false);

  start() {
    this.watchDocument(document);
    this.api.onDocument((doc) => this.watchDocument(doc));
    this.api.setStyle(QUICK_DELETE_CSS, 'danger-color');
    this.api.menu.addToolbarActions((context) => this.toolbarActions(context));
    this.api.patchComponent<MenuProps>('MAMenu', (Original) => (props) => {
      const onSelectAction: SelectAction = (event, action, ...rest) => {
        const context = rest[0] ?? {};
        if (isModifierHeld(event, resolveModifier(this.config.key)) && isDeleteAction(action)) {
          const channelId = context.channelId ?? props.channelId;
          const ts = context.ts ?? props.ts;
          if (channelId && ts) {
            this.deleteMessage({ channelId, ts, rollup: context.rollup ?? props.rollup });
            props.onTriggerClose?.(event);
            // Returning true makes MAMenu skip its own delete-confirmation handler.
            return true;
          }
        }
        return props.onSelectAction?.(event, action, ...rest);
      };
      return <Original {...props} onSelectAction={onSelectAction} />;
    });
    this.api.patchComponent<SlackToolbarProps>(
      {
        displayName: 'MessageActions',
        filter: (type: any) => typeof type?.prototype?.renderMessageActions === 'function',
      },
      (Original) => (props) => {
        this.held.use();
        return <Original {...props} />;
      },
    );
  }

  onSettingsChange(): void {
    if (this.held.get()) this.held.set(false);
  }

  private toolbarActions({ channelId, ts }: MessageMenuContext): ToolbarAction[] {
    if (!this.held.get() || !channelId || !ts) return [];
    if (!isOwnMessage(this.messageAt(channelId, ts), this.api.members.getCurrentMemberId())) return [];
    return [
      {
        id: QUICK_DELETE_ACTION,
        name: 'Delete message',
        icon: 'trash',
        onSelect: () => this.deleteMessage({ channelId, ts }),
      },
    ];
  }

  private messageAt(channelId: string, ts: string): unknown {
    return this.api.redux.getStore()?.getState()?.messages?.[channelId]?.[ts];
  }

  private deleteMessage({ channelId, ts, rollup }: DeleteTarget): void {
    // Payload matches what Slack's confirmation dialog sends for Delete.
    void this.api.redux
      .dispatchThunk('animateAndDeleteMessageApi', {
        channelId,
        ts,
        deleteThread: false,
        rollupTimestamps: rollupTimestamps(rollup),
      })
      .catch((error) => this.log('could not delete message', error));
  }

  private watchDocument(doc: Document): void {
    const win = doc.defaultView;
    if (!win) return;
    const sync = (event: KeyboardEvent | PointerEvent) => {
      const next = isModifierHeld(event, resolveModifier(this.config.key));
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
