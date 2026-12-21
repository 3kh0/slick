import { buttonKeys, settings, toolbarButtons } from '../meta.ts';
import { cachedVoiceFocusSupport, parseNoiseSuppression } from '../media/voiceFocus.ts';
import { AudioSettings } from './AudioSettings.tsx';
import type { LayoutSetting } from './callNavigation.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { ShaderEditor } from './ShaderEditor.tsx';

import { CameraMenu, LevelBars, SpeakerTest } from './Controls.tsx';
import { useMicLevel } from './PrejoinPopover.tsx';
import { CallLogPanel } from './CallLogPanel.tsx';
import type { SettingsPage } from './context.ts';
import { usePreferences } from './context.ts';
import type { IconName } from './icons.tsx';
import type { HuddleSettings } from '../meta.ts';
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

type SwitchKey = { [K in keyof HuddleSettings]: HuddleSettings[K] extends boolean ? K : never }[keyof HuddleSettings];
function Switch({
  option,
  label,
  hint,
  invert = false,
}: {
  option: SwitchKey;
  label?: string;
  hint?: string;
  invert?: boolean;
}) {
  const { useSettings, setSetting } = useHuddleUi();
  const checked = useSettings()[option];
  return (
    <Toggle
      label={label ?? settings[option].label}
      hint={hint}
      checked={invert ? !checked : checked}
      onChange={(v) => void setSetting(option, invert ? !v : v)}
    />
  );
}
function General({ report }: { report: (message: string, error: unknown) => void }) {
  const { useSettings, setSetting, useMuteOnJoin, setMuteOnJoin } = useHuddleUi();
  const cfg = useSettings();
  const mute = useMuteOnJoin();
  return (
    <>
      <h3>Where huddles open</h3>
      <div className="sbh-modes">
        {settings.layout.options.map(({ value, label }, i) => (
          <button
            type="button"
            aria-pressed={cfg.layout === value}
            key={value}
            onClick={() => void setSetting('layout', value as LayoutSetting)}
            title={label}
          >
            <span className={'sbh-mode sbh-mode--' + value}>
              <span>
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>
            {['In Slack', 'Minimised', 'New window', 'Picture in picture'][i]}
          </button>
        ))}
      </div>
      <Switch
        option="skipPreview"
        invert
        label="Show a preview before joining"
        hint={
          cfg.skipPreview
            ? 'Right-click the huddle button to preview. Incoming calls still show a preview.'
            : 'Check your mic and camera first.'
        }
      />
      <h3>When you join</h3>
      <Toggle
        label="Mute your microphone"
        hint="Uses your Slack preference."
        checked={mute}
        onChange={(value) => void setMuteOnJoin(value).catch((err) => report('Could not update Slack', err))}
      />
      <Switch option="cameraOnJoin" />
      <Switch option="captionsOnJoin" hint="Everyone can see when transcription is on." />
    </>
  );
}

function Audio({ report }: { report: (message: string, error: unknown) => void }) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const prefs = usePreferences();
  const [error, setError] = React.useState('');
  const watch = useMicLevel(state.status === 'idle', prefs.audioInputId || 'default', setError);
  return (
    <>
      <AudioSettings onControlError={report} />
      <div className="sbh-settings-row">
        <span>Input level</span>
        <LevelBars watch={state.status === 'connected' ? call.watchInputLevel : watch} />
        <SpeakerTest sinkId={prefs.audioOutputId || 'default'} onControlError={report} />
      </div>
      {error && <span role="alert">{error}</span>}
      <NoiseSuppressionField />
      <Switch option="autoGain" hint="Adjust microphone volume as you speak." />
    </>
  );
}
function Diagnostics() {
  const { call } = useHuddleUi();
  const state = useCallState();
  const [test, setTest] = React.useState('');
  const check = async () => {
    setTest('Checking devices…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setTest('Microphone and camera available.');
    } catch (error) {
      setTest((error as Error).message);
    }
  };
  return (
    <>
      <h3>Connection</h3>
      <p>{state.status === 'connected' ? state.connectionHealth + ' · ' + state.mediaRegion : 'No active huddle'}</p>
      <div className="sbh-settings-row">
        <button
          className="sbh-text-button"
          type="button"
          disabled={test === 'Checking devices…'}
          onClick={() => void check()}
        >
          Test microphone and camera
        </button>
        <span role="status">{test}</span>
      </div>
      <h3>Call logs</h3>
      <CallLogPanel log={call.log} />
    </>
  );
}
const sections: Partial<Record<SettingsPage, IconName>> = {
  General: 'settings',
  Audio: 'mic',
  Video: 'video',
  Layout: 'grid-3x3',
  Toolbar: 'ellipsis',
  Captions: 'captions',
  Shortcuts: 'log-in',
  Diagnostics: 'search',
};
export function HuddleSettingsPanel({
  page,
  navigate,
}: {
  page: SettingsPage;
  navigate: (page: SettingsPage) => void;
}) {
  const [error, setError] = React.useState('');
  const report = React.useCallback(
    (prefix: string, err: unknown) => setError(prefix + ': ' + ((err as Error)?.message ?? String(err))),
    [],
  );
  React.useEffect(() => setError(''), [page]);
  const editor = page === 'Effects';
  return (
    <div
      className="sbh-prefs"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') event.stopPropagation();
      }}
    >
      <div className={'sbh-settings' + (editor ? ' sbh-settings--editor' : '')}>
        {!editor && (
          <nav aria-label="Huddle settings">
            {(Object.keys(sections) as SettingsPage[]).map((key) => (
              <React.Fragment key={key}>
                {key === 'General' ? (
                  <h3>Setup</h3>
                ) : key === 'Layout' ? (
                  <h3>In a huddle</h3>
                ) : key === 'Shortcuts' ? (
                  <hr />
                ) : null}
                <button type="button" aria-current={key === page} onClick={() => navigate(key)}>
                  <Icon name={sections[key]!} size={16} />
                  {key}
                </button>
              </React.Fragment>
            ))}
          </nav>
        )}
        <section key={page} className="sbh-settings-body">
          <h2>
            {editor ? (
              <>
                <button type="button" className="sbh-text-button" onClick={() => navigate('Video')}>
                  ← Video
                </button>{' '}
                Effect editor
              </>
            ) : (
              page
            )}
          </h2>
          {error && <span role="alert">{error}</span>}
          {page === 'General' && <General report={report} />}
          {page === 'Audio' && <Audio report={report} />}
          {page === 'Video' && (
            <>
              <CameraMenu
                panel
                close={() => {}}
                dialogs={{ settings: () => navigate('Effects') }}
                onControlError={report}
              />
              <button type="button" className="sbh-text-button" onClick={() => navigate('Effects')}>
                Manage effects
              </button>
              <Switch option="mirrorPreview" hint="Only changes what you see." />
            </>
          )}
          {editor && <ShaderEditor onControlError={report} />}
          {page === 'Layout' && (
            <>
              <Switch option="highlightActiveSpeaker" />
              <Switch option="showInvitedTiles" />
              <Switch option="hideNonVideo" />
              <Switch option="compactNoVideo" />
              <ParticipantSide />
            </>
          )}
          {page === 'Toolbar' && (
            <>
              <Switch option="autoHideControls" />
              {buttonKeys.map((k) => (
                <Switch key={k} option={k} label={toolbarButtons[k].label} />
              ))}
            </>
          )}
          {page === 'Captions' && <Switch option="captionsOnJoin" />}
          {page === 'Shortcuts' && (
            <>
              <p>Show huddle · Control H</p>
              <p>Join or leave · Ctrl/⌘ Shift H</p>
              <p>Toggle sidebar · Ctrl/⌘ .</p>
            </>
          )}
          {page === 'Diagnostics' && <Diagnostics />}
        </section>
      </div>
    </div>
  );
}
function ParticipantSide() {
  const { useSettings, setSetting } = useHuddleUi();
  return (
    <label>
      Participant strip
      <select
        className="sbh-select"
        value={useSettings().participantSide}
        onChange={(event) => void setSetting('participantSide', event.target.value === 'left' ? 'left' : 'right')}
      >
        <option value="left">Left</option>
        <option value="right">Right</option>
      </select>
    </label>
  );
}
