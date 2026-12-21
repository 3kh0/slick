import { buttonKeys, settings, toolbarButtons } from '../meta.ts';
import { cachedVoiceFocusSupport, parseNoiseSuppression } from '../media/voiceFocus.ts';
import { AudioSettings } from './AudioSettings.tsx';
import type { LayoutSetting } from './callNavigation.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { ShaderEditor } from './ShaderEditor.tsx';

export interface SettingsHandle {
  open: (section?: 'video') => void;
}

interface SettingsDialogProps {
  handle: React.Ref<SettingsHandle>;
  onControlError: (prefix: string, error: unknown) => void;
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="sbh-settings-toggle">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
      <span>
        {label}
        {hint && <span className="sbh-hint">{hint}</span>}
      </span>
    </label>
  );
}

function noiseSuppressionHint(fallback: string, supported: boolean | undefined): string {
  if (fallback === 'unsupported' || (!fallback && supported === false))
    return 'Not supported on this device, using browser suppression.';
  if (fallback === 'failed') return "Voice Focus couldn't start, using browser suppression.";
  return "The noise suppression Slack's own huddles use.";
}

function NoiseSuppressionField() {
  const { useNoiseSuppression, setNoiseSuppression } = useHuddleUi();
  const mode = useNoiseSuppression();
  const state = useCallState();
  const fallback = state.status === 'connected' ? state.audioProcessing.fallback : '';
  const supported = React.useMemo(() => cachedVoiceFocusSupport(localStorage, navigator.userAgent), [fallback]);
  const id = React.useId();
  return (
    <label className="sbh-settings-field">
      <span>Noise suppression</span>
      <select
        className="sbh-select"
        value={mode}
        aria-describedby={mode === 'voiceFocus' ? `${id}-hint` : undefined}
        onChange={(event) => setNoiseSuppression(parseNoiseSuppression(event.currentTarget.value))}
      >
        <option value="voiceFocus">Voice Focus</option>
        <option value="browser">Browser</option>
        <option value="off">Off</option>
      </select>
      {mode === 'voiceFocus' && (
        <span id={`${id}-hint`} className="sbh-hint">
          {noiseSuppressionHint(fallback, supported)}
        </span>
      )}
    </label>
  );
}

function OpenAsField() {
  const { useLayoutSetting, setLayoutSetting } = useHuddleUi();
  const layout = useLayoutSetting();
  const id = React.useId();
  return (
    <label className="sbh-settings-field">
      <span>{settings.layout.label}</span>
      <select
        className="sbh-select"
        value={layout}
        aria-describedby={`${id}-hint`}
        onChange={(event) => setLayoutSetting(event.currentTarget.value as LayoutSetting)}
      >
        {settings.layout.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span id={`${id}-hint`} className="sbh-hint">
        For the next huddle. The buttons at the top right move this one.
      </span>
    </label>
  );
}

// Stays mounted while closed, so unsaved shader edits survive closing it.
export function SettingsDialog({ handle, onControlError }: SettingsDialogProps) {
  const { useParticipantSide, setParticipantSide, useHideNonVideo, setHideNonVideo } = useHuddleUi();
  const { useShowInvitedTiles, setShowInvitedTiles, useHighlightActiveSpeaker, setHighlightActiveSpeaker } =
    useHuddleUi();
  const { useToolbar, setToolbarOption } = useHuddleUi();
  const { compactControls, autoHideControls, pinned } = useToolbar();
  const participantSide = useParticipantSide();
  const hideNonVideo = useHideNonVideo();
  const showInvitedTiles = useShowInvitedTiles();
  const highlightActiveSpeaker = useHighlightActiveSpeaker();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const video = React.useRef<HTMLElement>(null);
  const id = React.useId();

  React.useImperativeHandle(handle, () => ({
    open: (section) => {
      if (!dialog.current?.open) dialog.current?.showModal();
      if (section === 'video') video.current?.scrollIntoView({ block: 'start' });
    },
  }));

  return (
    <dialog
      ref={dialog}
      className="sbh-settings"
      aria-labelledby={`${id}-title`}
      // Keys typed here (shader code) mustn't reach Slack's own keyboard shortcuts.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header className="sbh-settings-header">
        <h2 id={`${id}-title`}>Huddle settings</h2>
        <button
          type="button"
          className="sbh-icon-button"
          onClick={() => dialog.current?.close()}
          aria-label="Close settings"
          title="Close"
        >
          <Icon name="x" size={18} />
        </button>
      </header>
      <div className="sbh-settings-body">
        <section className="sbh-settings-section" aria-labelledby={`${id}-audio`}>
          <h3 id={`${id}-audio`}>Audio</h3>
          <AudioSettings onControlError={onControlError} />
          <NoiseSuppressionField />
        </section>
        <section className="sbh-settings-section" aria-labelledby={`${id}-layout`}>
          <h3 id={`${id}-layout`}>Layout</h3>
          <OpenAsField />
          <label className="sbh-settings-field">
            <span>Participants beside screen shares</span>
            <select
              className="sbh-select"
              value={participantSide}
              onChange={(event) => setParticipantSide(event.target.value as 'left' | 'right')}
            >
              <option value="left">Left</option>
              <option value="right">Right</option>
            </select>
          </label>
          <Toggle
            label="Hide non-video participants"
            hint="Raised hands and screen shares stay visible."
            checked={hideNonVideo}
            onChange={setHideNonVideo}
          />
          <Toggle
            label="Show invited people as tiles"
            hint="Faded until they join. They're always listed under People."
            checked={showInvitedTiles}
            onChange={setShowInvitedTiles}
          />
          <Toggle
            label="Highlight the active speaker"
            hint="A glow around whoever's been talking most. Everyone who's talking still gets a ring."
            checked={highlightActiveSpeaker}
            onChange={setHighlightActiveSpeaker}
          />
          <Toggle
            label="Auto-hide controls after three seconds"
            hint="Move the pointer or press a key to bring them back."
            checked={autoHideControls}
            onChange={(checked) => setToolbarOption('autoHideControls', checked)}
          />
        </section>
        <section className="sbh-settings-section" aria-labelledby={`${id}-toolbar`}>
          <h3 id={`${id}-toolbar`}>Toolbar</h3>
          <Toggle
            label="Group extra controls under More options"
            checked={compactControls}
            onChange={(checked) => setToolbarOption('compactControls', checked)}
          />
          {compactControls && (
            <div className="sbh-toolbar-options">
              {buttonKeys.map((key) => (
                <Toggle
                  key={key}
                  label={toolbarButtons[key].label}
                  checked={pinned.includes(key)}
                  onChange={(checked) => setToolbarOption(key, checked)}
                />
              ))}
            </div>
          )}
        </section>
        <section ref={video} className="sbh-settings-section" aria-labelledby={`${id}-video`}>
          <h3 id={`${id}-video`}>Video effects</h3>
          <ShaderEditor onControlError={onControlError} />
        </section>
      </div>
    </dialog>
  );
}
