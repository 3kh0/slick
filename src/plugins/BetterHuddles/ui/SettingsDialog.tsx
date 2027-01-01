import {
  buttonKeys,
  settings,
  toolbarButtons,
  visibleButtons,
  cardButtons,
  defaultCard,
  pinnedButtons,
  type ToolbarButton,
} from '../meta.ts';
import { cachedVoiceFocusSupport, parseNoiseSuppression } from '../media/voiceFocus.ts';
import { AudioSettings } from './AudioSettings.tsx';
import type { LayoutSetting } from './callNavigation.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { ShaderEditor } from './ShaderEditor.tsx';

import { CameraMenu, LevelBars, SpeakerTest } from './Controls.tsx';
import { MicrophoneTest } from './MicrophoneTest.tsx';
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
        disabled={Boolean(state.micHint)}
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
  const { useSettings, setSetting, useSlackPref, setSlackPref, desktop } = useHuddleUi();
  const cfg = useSettings();
  const mute = useSlackPref('huddles_mute_by_default');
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
      {desktop && <Switch option="alwaysOnTop" hint="Keep popped-out huddles above other apps." />}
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
      <h3>Picture in picture</h3>
      <div className="sbh-modes sbh-pip-modes" role="group" aria-label={settings.pipLayout.label}>
        {settings.pipLayout.options.map(({ value, label }) => (
          <button
            type="button"
            key={value}
            aria-pressed={cfg.pipLayout === value}
            onClick={() => void setSetting('pipLayout', value)}
          >
            <span className={'sbh-pip-sample sbh-pip-sample--' + value} aria-hidden="true">
              {value === 'video' && (
                <span className="sbh-pip-sample-grid">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              )}
              <span className="sbh-pip-sample-info" />
              <span className="sbh-pip-sample-controls">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>
            {label}
          </button>
        ))}
      </div>
      <Switch
        option="pipHoverControls"
        hint="In Card and Video, hover or tab to swap details for controls. Bar always shows both."
      />
      {desktop && <Switch option="autoPip" hint="Stays open while you’re sharing your screen." />}
      <h3>When you join</h3>
      <Toggle
        label="Mute your microphone"
        hint="Uses your Slack preference."
        checked={mute}
        onChange={(value) =>
          void setSlackPref('huddles_mute_by_default', value).catch((err) => report('Could not update Slack', err))
        }
      />
      {desktop && <Switch option="autoLeave" />}
      <Switch
        option="autoRejoin"
        hint="Rejoin the same thread with your previous mic and camera settings. No one is invited."
      />
      <Switch option="cameraOnJoin" />
      <Switch option="captionsOnJoin" hint="Everyone can see when transcription is on." />
    </>
  );
}

function Shortcuts() {
  const { useSettings, setSetting, useShortcutStatus, desktop } = useHuddleUi();
  const cfg = useSettings();
  const { error, label: desktopKey } = useShortcutStatus();
  return (
    <>
      <label className="sbh-settings-field">
        <span>Mute or unmute</span>
        <select
          value={cfg.muteShortcut}
          onChange={(e) => void setSetting('muteShortcut', e.target.value as HuddleSettings['muteShortcut'])}
        >
          {settings.muteShortcut.options.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="sbh-hint">Tap to toggle your mic. When muted, hold to talk and release to mute again.</span>
      </label>
      {desktop && (
        <Switch
          option="globalMute"
          hint={
            navigator.platform.startsWith('Mac')
              ? 'Hold to talk in the background requires macOS 15.2 or later.'
              : navigator.platform.startsWith('Linux')
                ? 'On Wayland, your desktop may ask you to approve a shortcut when you join a huddle.'
                : 'In the background, the shortcut only toggles your mic.'
          }
        />
      )}
      {desktopKey && (
        <p>
          Desktop shortcut <kbd>{desktopKey}</kbd>
        </p>
      )}
      {error === 'wayland' && (
        <p role="alert">
          Hold to talk only works while Slack is focused. Check that your desktop supports global shortcuts and allows
          Slick to use them.
        </p>
      )}
      {error === 'conflict' && (
        <p role="alert">This shortcut is unavailable outside Slack. Pick another combination.</p>
      )}
    </>
  );
}
function Audio({ report }: { report: (message: string, error: unknown) => void }) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const { useSlackPref, setSlackPref } = useHuddleUi();
  const silence = useSlackPref('mute_huddle_sounds');
  const pops = useSlackPref('huddles_reactions_play_sound');
  const save = (key: string, value: boolean) =>
    void setSlackPref(key, value).catch((err) => report('Could not update Slack', err));
  const prefs = usePreferences();
  const [error, setError] = React.useState('');
  const preview = React.useRef<MediaStream | null>(null);
  const input = state.activeAudioInputId || prefs.audioInputId || 'default';
  const output = prefs.audioOutputId || 'default';
  const watch = useMicLevel(state.status === 'idle', input, setError, preview);
  const canTest = state.status === 'idle' || (state.status === 'connected' && state.muted && !state.micHint);
  return (
    <>
      <AudioSettings onControlError={report} />
      <div className="sbh-audio-test">
        <div className="sbh-settings-row">
          <span>Input level</span>
          <LevelBars watch={state.status === 'connected' ? call.watchInputLevel : watch} />
        </div>
        <div className="sbh-test-buttons">
          {canTest && (
            <MicrophoneTest
              key={JSON.stringify([state.status, input, output])}
              preview={preview}
              input={input}
              output={output}
              report={report}
            />
          )}
          <SpeakerTest full sinkId={output} onControlError={report} />
        </div>
        <span className="sbh-hint">
          {state.micHint
            ? 'You can listen while your microphone is unavailable.'
            : canTest
              ? 'Record four seconds, then hear yourself through your selected speaker. The clip stays on this device and is discarded after playback.'
              : 'Mute yourself to test the microphone privately.'}
        </span>
      </div>
      {error && <span role="alert">{error}</span>}
      <NoiseSuppressionField />
      <Switch option="autoGain" hint="Adjust microphone volume as you speak." />
      <h3>Participant controls</h3>
      <Switch option="allowMute" hint="Only you can turn your microphone back on." />
      <Switch option="showMuter" hint="Include their name in the mute notification." />
      <h3>Sounds</h3>
      <Toggle
        label="Play Slack huddle sounds"
        hint={silence ? 'All huddle sounds are muted, including the ones below.' : 'Includes join and leave sounds.'}
        checked={!silence}
        onChange={(v) => save('mute_huddle_sounds', !v)}
      />
      <Switch option="muteSound" />
      <Switch option="unmuteSound" />
      <Toggle
        label="Play a sound for reactions"
        checked={pops}
        onChange={(v) => save('huddles_reactions_play_sound', v)}
      />
    </>
  );
}
function ScreenSharing() {
  const { desktop, useSettings, setSetting } = useHuddleUi();
  const cfg = useSettings();
  const linux = desktop && navigator.platform.startsWith('Linux');
  const hint = !desktop
    ? 'Audio depends on the source and browser. Choose audio in the browser picker too.'
    : navigator.platform.startsWith('Mac')
      ? 'On macOS 15.2 or later, a window shares its app’s audio. A full screen shares other apps’ audio and excludes this huddle.'
      : linux
        ? 'Desktop shares all playback except Slick and Slack. Choose a single app from the screen sharing menu.'
        : 'On Windows 11, share sound from the selected app or other apps on your screen. Slick audio is excluded.';
  return (
    <>
      <h3>Audio</h3>
      <Switch option="shareAudio" label="Include audio" hint={hint} />
      <h3>Video quality</h3>
      {(['shareResolution', 'shareFrameRate'] as const).map((key) => (
        <label key={key} className="sbh-settings-field">
          <span>{settings[key].label}</span>
          <select
            className="sbh-select"
            value={cfg[key]}
            onChange={(e) => void setSetting(key, e.currentTarget.value as HuddleSettings[typeof key])}
          >
            {settings[key].options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <span className="sbh-hint">
        These limits apply to your next share. Actual quality depends on the huddle and your connection.
      </span>
      <h3>Drawing</h3>
      <Switch
        option="allowDrawing"
        hint="Let huddle participants draw on your share. You can change this from More during a share."
      />
      {desktop && /^(Mac|Win)/.test(navigator.platform) && (
        <Switch option="showSharePen" hint="Show the pen beside the floating controls when drawing is allowed." />
      )}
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
      {state.status === 'connected' && (
        <Toggle
          label="Audio only"
          hint="Stop your camera and screen share and pause incoming video for this huddle."
          checked={state.audioOnly}
          onChange={() => void call.toggleAudioOnly().catch((e) => setTest((e as Error).message))}
        />
      )}
      <Switch
        option="videoStats"
        hint="Print resolution, latency and packet loss every five seconds while connected."
      />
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
  'Screen sharing': 'screen-share',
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
      {editor ? (
        <ShaderEditor onControlError={report} error={error} />
      ) : (
        <div className="sbh-settings">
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
          <section key={page} className="sbh-settings-body">
            <h2>{page}</h2>
            {error && <span role="alert">{error}</span>}
            {page === 'General' && <General report={report} />}
            {page === 'Audio' && <Audio report={report} />}
            {page === 'Screen sharing' && <ScreenSharing />}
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
            {page === 'Layout' && <Layout />}
            {page === 'Toolbar' && <ToolbarSettings />}
            {page === 'Captions' && <CaptionSettings general={() => navigate('General')} />}
            {page === 'Shortcuts' && (
              <>
                <Shortcuts />
                <p>Show huddle · Control H</p>
                <p>Join or leave · {navigator.platform.startsWith('Mac') ? '⌘ Shift H' : 'Ctrl Alt Shift H'}</p>
                <p>Close sidebar · Ctrl/⌘ .</p>
              </>
            )}
            {page === 'Diagnostics' && <Diagnostics />}
          </section>
        </div>
      )}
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
        onChange={(event) =>
          void setSetting('participantSide', event.target.value as HuddleSettings['participantSide'])
        }
      >
        {settings.participantSide.options.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
const pinIcons: Record<ToolbarButton, IconName> = {
  pinMic: 'mic',
  pinCamera: 'video',
  pinHand: 'hand',
  pinShare: 'screen-share',
  pinSettings: 'settings',
  pinCaptions: 'captions',
  pinTopic: 'pencil',
  pinInvite: 'user-plus',
  pinAudioOnly: 'headphones',
  pinReact: 'smile',
  pinStickers: 'sticker',
  pinTheme: 'palette',
  pinThread: 'message-square',
  pinChannel: 'hash',
  pinLink: 'link',
};
function Segments({ items, current, choose }: { items: string[]; current: string; choose: (key: string) => void }) {
  return (
    <div className="sbh-segments">
      {items.map((item) => (
        <button key={item} type="button" aria-pressed={item === current} onClick={() => choose(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}
function ToolbarSettings() {
  const { useSettings, setPins } = useHuddleUi();
  const config = useSettings();
  const [surface, setSurface] = React.useState('Full huddle');
  const card = surface === 'Minimised card';
  const [saving, setSaving] = React.useState(false);
  const pins = card ? cardButtons(config.cardButtons) : visibleButtons(config);
  const save = async (keys: ToolbarButton[]) => {
    setSaving(true);
    try {
      await setPins(keys, card);
    } finally {
      setSaving(false);
    }
  };
  const choose = (key: ToolbarButton) => {
    if (pins.includes(key)) void save(pins.filter((k) => k !== key));
    else if (!card || pins.length < 3) void save([...pins, key]);
  };
  return (
    <>
      <Segments
        items={['Full huddle', 'Minimised card', 'Sidebar']}
        current={surface}
        choose={(value) => {
          setSurface(value);
        }}
      />
      {surface === 'Sidebar' ? (
        <>
          <h3>Sidebar shortcuts</h3>
          <p className="sbh-hint">Choose which panels you can open from the bottom right of the huddle.</p>
          <Switch option="sidebarChat" />
          <Switch option="sidebarPeople" />
          <Switch option="sidebarCaptions" />
          <Switch option="sidebarNotes" hint="Open the conversation’s shared canvas." />
        </>
      ) : (
        <>
          <div className="sbh-pin-demo" data-card={card}>
            {pins.map((key) => (
              <span key={key} title={toolbarButtons[key].label}>
                <Icon name={pinIcons[key]} size={17} />
              </span>
            ))}
            {(card || pins.length < buttonKeys.length) && (
              <span title="More">
                <Icon name="ellipsis" size={17} />
              </span>
            )}
            <span title="Leave">
              <Icon name="phone-off" size={17} />
            </span>
          </div>
          <p className="sbh-hint">
            {card
              ? 'Choose up to three buttons. Uncheck one to make room for another.'
              : 'Uncheck a button to move it to More.'}
          </p>
          <div className="sbh-settings-row">
            <h3>
              Visible buttons · {pins.length}
              {card ? ' / 3' : ''}
            </h3>
            <button
              type="button"
              className="sbh-text-button"
              disabled={saving}
              onClick={() => void save(card ? defaultCard : pinnedButtons({}))}
            >
              Restore defaults
            </button>
          </div>
          <div className="sbh-pins">
            {buttonKeys.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  disabled={saving || (card && pins.length >= 3 && !pins.includes(k))}
                  checked={pins.includes(k)}
                  onChange={() => choose(k)}
                />
                <Icon name={pinIcons[k]} size={16} />
                {toolbarButtons[k].label}
              </label>
            ))}
          </div>
          {!card && <Switch option="autoHideControls" label="Hide the header and controls after three seconds" />}
        </>
      )}
    </>
  );
}
function Layout() {
  const { useSettings, setSetting } = useHuddleUi();
  const cfg = useSettings();
  const [tab, setTab] = React.useState('People');
  const sharing = tab === 'Sharing';
  const strip = sharing && !cfg.gridShares;
  return (
    <>
      <Segments current={tab} items={['People', 'Sharing', 'Appearance']} choose={setTab} />
      {tab === 'Appearance' ? (
        <>
          <h3>Huddle themes</h3>
          <Switch option="showThemes" hint="Show the theme everyone shares. Your camera background stays separate." />
          <h3>Reactions</h3>
          <Switch option="showReactions" />
          <Switch option="animateReactions" hint="Follows your system’s reduced motion setting." />
          <Switch option="showGifs" hint="Available where your workspace allows GIFs." />
        </>
      ) : (
        <>
          <div
            aria-hidden="true"
            className="sbh-layout-sample"
            data-bottom={(strip && cfg.participantSide === 'bottom') || undefined}
            style={{ flexDirection: strip && cfg.participantSide === 'left' ? 'row-reverse' : undefined }}
          >
            {sharing && (
              <strong>
                <Icon name="screen-share" size={24} />
              </strong>
            )}
            {strip ? (
              cfg.participantSide !== 'hidden' && (
                <div
                  className="sbh-sample-strip"
                  style={{ width: cfg.participantSide === 'bottom' ? undefined : cfg.compactNoVideo ? 36 : 68 }}
                >
                  <i />
                  <i />
                  <i />
                </div>
              )
            ) : (
              <>
                <span
                  style={{
                    outline: cfg.speakingOutline ? '2px solid var(--sbh-speaking-ring)' : 'none',
                    boxShadow: cfg.highlightActiveSpeaker ? '0 0 16px var(--sbh-speaking-ring)' : 'none',
                  }}
                >
                  AJ
                </span>
                <span>SK</span>
                {!cfg.hideNonVideo && (
                  <div className="sbh-sample-photos" data-grouped={cfg.groupPhotos || undefined}>
                    <span>RT</span>
                    <span>MB</span>
                    <span>LP</span>
                    <span>CK</span>
                  </div>
                )}
                {!cfg.hideNonVideo && cfg.showInvitedTiles && <span style={{ opacity: 0.5 }}>JT</span>}
              </>
            )}
          </div>
          {sharing ? (
            <>
              <h3>When someone shares a screen</h3>
              <Segments
                items={['Equal grid', 'Participant strip']}
                current={cfg.gridShares ? 'Equal grid' : 'Participant strip'}
                choose={(item) => void setSetting('gridShares', item === 'Equal grid')}
              />
              {!cfg.gridShares && (
                <Switch option="firstShare" hint="Use the profile photos in the header to switch between screens." />
              )}
              <ParticipantSide />
              <Switch option="compactNoVideo" />
            </>
          ) : (
            <>
              <Switch option="speakingOutline" />
              <Switch option="highlightActiveSpeaker" label="Add a glow to the most active speaker" />
              <Switch
                option="hideNonVideo"
                label="Hide people with their camera off"
                hint="Raised hands stay visible."
              />
              {cfg.hideNonVideo && (
                <Switch
                  option="showTalking"
                  hint="Group people with cameras off while they talk. Their names fade after 1.5 seconds of silence."
                />
              )}
              <Switch
                option="groupPhotos"
                hint="Group two to four photos beside video. Turn off for equal-height tiles."
              />
              <Switch option="showInvitedTiles" label="Show invited people until they join" />
            </>
          )}
        </>
      )}
    </>
  );
}
function CaptionSettings({ general }: { general: () => void }) {
  const { useSettings, setSetting } = useHuddleUi();
  const cfg = useSettings();
  return (
    <>
      <h3>Caption size</h3>
      <Segments
        items={['Small', 'Medium', 'Large']}
        current={cfg.captionSize}
        choose={(value) => void setSetting('captionSize', value as HuddleSettings['captionSize'])}
      />
      <Switch
        option="overlayCaptions"
        hint="Keep tiles full size and show captions over the bottom left. Drag the right edge of the captions to resize."
      />
      <div className="sbh-settings-row">
        Captions on join · {cfg.captionsOnJoin ? 'On' : 'Off'}
        <button type="button" className="sbh-text-button" onClick={general}>
          Change in General →
        </button>
      </div>
    </>
  );
}
