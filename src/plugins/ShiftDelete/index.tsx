import { SlickPlugin, type SlickAPI } from '$slick';
import type { MessageMenuContext, ToolbarAction, ToolbarProps as SlackToolbarProps } from '../../app/api/menu.tsx';
import {
  type ActionDescriptor,
  capturedKey,
  DEFAULT_KEY,
  isDeleteAction,
  isModifierHeld,
  isModifierKey,
  isOwnMessage,
  isTriggerHeld,
  keyLabel,
  type ModifierEvent,
  type Rollup,
  resolveBinding,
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
const SETTINGS_CSS = `
  .slick-sd-key-editor { display: flex; align-items: center; gap: 16px; padding: 14px 16px; }
  .slick-sd-key-text { flex: 1 1 auto; min-width: 0; }
  .slick-sd-key-title { font-weight: 700; line-height: 22px; }
  .slick-sd-key-hint { margin: 0; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
  .slick-sd-key-row { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; max-width: 100%; flex-wrap: wrap; }
  .slick-sd-key-button, .slick-sd-key-reset { height: 34px; padding: 0 12px; border-radius: 7px;
    border: 1px solid var(--dt_color-otl-ter, #fff2); background: none; color: inherit; cursor: pointer; font: inherit; font-size: 13px; }
  .slick-sd-key-button { display: inline-flex; align-items: center; justify-content: center; min-width: 96px; }
  .slick-sd-key-button:hover, .slick-sd-key-reset:hover { border-color: var(--dt_color-content-sec, #fff8); }
  .slick-sd-key-button[data-recording="true"] { border-color: var(--dt_color-content-hgl-1, #1d9bd1);
    box-shadow: 0 0 0 1px var(--dt_color-content-hgl-1, #1d9bd1); color: var(--dt_color-content-sec, inherit); }
  .slick-sd-key-button kbd { font: inherit; font-weight: 600; letter-spacing: .3px; }
`;

function KeyEditor({
  api,
  initialKey,
  onError,
}: {
  api: SlickAPI;
  initialKey: string;
  onError: (error: unknown) => void;
}) {
  const [binding, setBinding] = React.useState(() => resolveBinding(initialKey));
  const [recording, setRecording] = React.useState(false);
  const ref = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (recording) ref.current?.focus();
  }, [recording]);

  const stop = () => setRecording(false);
  const save = async (next: string) => {
    const normalized = resolveBinding(next);
    const previous = binding;
    setBinding(normalized);
    try {
      await api.settings.set('key', normalized);
    } catch (error) {
      setBinding(previous);
      onError(error);
    }
  };

  return (
    <div className="slick-settings__field slick-sd-key-editor">
      <div className="slick-settings__field-text slick-sd-key-text">
        <div className="slick-settings__field-label slick-sd-key-title">{meta.settings.key.label}</div>
        <div className="slick-settings__field-description slick-sd-key-hint">{meta.settings.key.description}</div>
        {recording && (
          <div className="slick-settings__field-description slick-sd-key-hint">Press any key. Escape cancels.</div>
        )}
      </div>
      <div className="slick-settings__field-control slick-sd-key-row">
        <button
          ref={ref}
          type="button"
          className="slick-sd-key-button"
          data-recording={recording ? 'true' : 'false'}
          aria-label={recording ? 'Press any key. Escape cancels.' : `Hold key ${keyLabel(binding)}. Press to change.`}
          onClick={() => setRecording(true)}
          onBlur={stop}
          onKeyDown={(event) => {
            if (!recording) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Escape') return stop();
            const next = capturedKey(event.nativeEvent);
            if (!next) return;
            stop();
            void save(next);
          }}
          onKeyUp={(event) => {
            if (!recording) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          {recording ? 'Press a key…' : <kbd>{keyLabel(binding)}</kbd>}
        </button>
        <button
          type="button"
          className="slick-sd-key-reset"
          onClick={() => {
            stop();
            void save(DEFAULT_KEY);
          }}
        >
          Reset to Shift
        </button>
      </div>
    </div>
  );
}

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
    this.api.setStyle(QUICK_DELETE_CSS + SETTINGS_CSS, 'styles');
    this.api.settings.panel(() => (
      <KeyEditor
        api={this.api}
        initialKey={resolveBinding(this.config.key)}
        onError={(error) => this.log('could not save key', error)}
      />
    ));
    this.api.menu.addToolbarActions((context) => this.toolbarActions(context));
    this.api.patchComponent<MenuProps>('MAMenu', (Original) => (props) => {
      const onSelectAction: SelectAction = (event, action, ...rest) => {
        const context = rest[0] ?? {};
        const binding = resolveBinding(this.config.key);
        if (isTriggerHeld(event, binding, this.held.get()) && isDeleteAction(action)) {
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
      const binding = resolveBinding(this.config.key);
      let next: boolean;
      if (isModifierKey(binding)) {
        next = isModifierHeld(event, binding);
      } else if (event.type === 'keydown' || event.type === 'keyup') {
        if (capturedKey(event as KeyboardEvent) !== binding) return;
        next = event.type === 'keydown';
      } else {
        return;
      }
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
