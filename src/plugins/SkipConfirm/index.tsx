import { SlickPlugin, type SlickAPI } from '$slick';
import type { MessageMenuContext, ToolbarAction, ToolbarProps as SlackToolbarProps } from '../../app/api/menu.tsx';
import {
  capturedKey,
  DEFAULT_KEY,
  isModifierHeld,
  isModifierKey,
  isOwnMessage,
  isTriggerHeld,
  keyLabel,
  resolveBinding,
} from './helpers.ts';
import { installDialogs } from './dialogs.tsx';
import * as meta from './meta.ts';

const QUICK_DELETE_ACTION = 'slick_skip_confirm_delete';
const QUICK_DELETE_CSS =
  'button[data-qa="slick_skip_confirm_delete"], button[data-qa="slick_skip_confirm_delete"] svg, button[data-qa="slick_skip_confirm_delete"] path { color: var(--dt_color-content-imp) !important; } ' +
  'button[data-qa="slick_skip_confirm_delete"] path { fill: var(--dt_color-content-imp) !important; }';
const SETTINGS_CSS = `
  .slick-sc-key-editor { display: flex; align-items: center; gap: 16px; padding: 14px 16px; }
  .slick-sc-key-text { flex: 1 1 auto; min-width: 0; }
  .slick-sc-key-title { font-weight: 700; line-height: 22px; }
  .slick-sc-key-hint { margin: 0; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
  .slick-sc-key-row { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; max-width: 100%; flex-wrap: wrap; }
  .slick-sc-key-button, .slick-sc-key-reset { height: 34px; padding: 0 12px; border-radius: 7px;
    border: 1px solid var(--dt_color-otl-ter, #fff2); background: none; color: inherit; cursor: pointer; font: inherit; font-size: 13px; }
  .slick-sc-key-button { display: inline-flex; align-items: center; justify-content: center; min-width: 96px; }
  .slick-sc-key-button:hover, .slick-sc-key-reset:hover { border-color: var(--dt_color-content-sec, #fff8); }
  .slick-sc-key-button[data-recording="true"] { border-color: var(--dt_color-content-hgl-1, #1d9bd1);
    box-shadow: 0 0 0 1px var(--dt_color-content-hgl-1, #1d9bd1); color: var(--dt_color-content-sec, inherit); }
  .slick-sc-key-button kbd { font: inherit; font-weight: 600; letter-spacing: .3px; }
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
      if (!(await api.settings.set('key', normalized))) throw new Error('Could not save hold key');
    } catch (error) {
      setBinding(previous);
      onError(error);
    }
  };

  return (
    <div className="slick-settings__field slick-sc-key-editor">
      <div className="slick-settings__field-text slick-sc-key-text">
        <div className="slick-settings__field-label slick-sc-key-title">{meta.settings.key.label}</div>
        <div className="slick-settings__field-description slick-sc-key-hint">{meta.settings.key.description}</div>
        {recording && (
          <div className="slick-settings__field-description slick-sc-key-hint">Press any key. Escape cancels.</div>
        )}
      </div>
      <div className="slick-settings__field-control slick-sc-key-row">
        <button
          ref={ref}
          type="button"
          className="slick-sc-key-button"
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
          className="slick-sc-key-reset"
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

export default class SkipConfirm extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['members', 'menu', 'redux'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = Object.keys(meta.settings);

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
    installDialogs(
      this.api,
      (channelId, ts) => this.ownMessage(channelId, ts),
      (action) => {
        const mode = this.config[action];
        return mode === 'always' || (mode === 'hold' && this.held.get());
      },
    );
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
    this.held.set(false);
    this.api.redux.refresh();
  }

  private toolbarActions({ channelId, ts }: MessageMenuContext): ToolbarAction[] {
    if (!this.config.quickDelete || this.config.deleteMessage === 'ask' || !this.held.get()) return [];
    if (!channelId || !ts || !this.ownMessage(channelId, ts)) return [];
    return [
      {
        id: QUICK_DELETE_ACTION,
        name: 'Delete message',
        icon: 'trash',
        onSelect: (event) => {
          if (!this.api.isActive() || !this.config.quickDelete || this.config.deleteMessage === 'ask') return;
          if (!isTriggerHeld(event, resolveBinding(this.config.key), this.held.get())) return;
          if (this.ownMessage(channelId, ts)) this.deleteMessage(channelId, ts);
        },
      },
    ];
  }

  private ownMessage(channelId: string, ts: string): boolean {
    const message = this.api.redux.getRawState()?.messages?.[channelId]?.[ts];
    return isOwnMessage(message, this.api.members.getCurrentMemberId());
  }

  private deleteMessage(channelId: string, ts: string): void {
    // Payload matches what Slack's confirmation dialog sends for Delete.
    void this.api.redux
      .dispatchThunk('animateAndDeleteMessageApi', {
        channelId,
        ts,
        deleteThread: false,
        rollupTimestamps: [],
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
      this.held.set(false);
      this.api.redux.refresh();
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
