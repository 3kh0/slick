import { useControlTip } from './useControlTip.ts';
// The call controls under the stage and the sidebar tabs beside them.

import { buttonKeys, fitToolbar, settings, visibleButtons, type ToolbarButton } from '../meta.ts';
import { playTestTone } from '../media/audioDevices.ts';
import { effectChoices, findEffect, selectedVideoInput, videoInputChoices } from '../media/videoEffects.ts';
import { toggledNoiseSuppression } from '../media/voiceFocus.ts';
import { useAudioDevices, useMediaDevices, type AudioChoice } from './AudioSettings.tsx';
import { callAttendees } from './callText.ts';
import { useCallState, useHuddleUi, usePreferences, type SidebarPage } from './context.ts';
import type { CallDialogs } from './dialogs.ts';
import { Dropdown } from './Dropdown.tsx';
import { Icon, type IconName } from './icons.tsx';
import { Menu, MenuItem, MenuSeparator, usePopover } from './Menu.tsx';
import { useThreadUnread } from './ThreadPane.tsx';
import {
  backgroundBlocker,
  backgroundFailure,
  BackgroundTiles,
  EffectPicker,
  PreviewVideo,
  usePreviewStream,
} from './VideoSettings.tsx';

export type Tone = 'default' | 'active' | 'off' | 'danger';
export type ControlError = (prefix: string, error: unknown, retry?: () => void) => void;

interface ControlButtonProps {
  sharingAudio?: boolean;
  label: string;
  icon: IconName;
  onClick: () => void;
  popoverTarget?: string;
  pressed?: boolean;
  tone?: Tone;
  disabled?: boolean;
  /** A count, or `true` for a dot. */
  badge?: number | boolean;
  /** `count` is a neutral tally (people here) rather than something new to look at. */
  badgeKind?: 'alert' | 'count';
}

export function ShareAudioBadge() {
  return (
    <span className="sbh-share-badge" aria-hidden="true">
      <Icon name="volume" size={14} />
    </span>
  );
}

function Badge({ value, kind }: { value: number | boolean; kind: 'alert' | 'count' }) {
  if (!value) return null;
  return (
    <span className={`sbh-control-badge sbh-control-badge--${kind}`} aria-hidden="true">
      {typeof value === 'number' ? (value > 9 ? '9+' : value) : ''}
    </span>
  );
}

/** A round call-control button; `tone="danger"` is the red hang-up button. */
export function ControlButton({
  label,
  icon,
  onClick,
  popoverTarget,
  pressed,
  tone = 'default',
  disabled = false,
  sharingAudio,
  badge = false,
  badgeKind = 'alert',
}: ControlButtonProps) {
  return (
    <button
      type="button"
      className={`sbh-control sbh-control--${tone}${sharingAudio !== undefined ? ' sbh-share-control' : ''}`}
      onClick={popoverTarget ? undefined : onClick}
      popoverTarget={popoverTarget}
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={label}
      {...useControlTip(label)}
    >
      <Icon name={icon} size={20} />
      {sharingAudio && <ShareAudioBadge />}
      <Badge value={badge} kind={badgeKind} />
    </button>
  );
}

/** Everything a toolbar button needs, so it can render as a button or as a More options item. */
export interface ControlSpec {
  sharingAudio?: boolean;
  label: string;
  icon: IconName;
  onClick: () => void;
  popoverTarget?: string;
  pressed?: boolean;
  tone?: Tone;
  disabled?: boolean;
}

export function useControlSpecs(
  onControlError: ControlError,
  dialogs: CallDialogs,
): Record<ToolbarButton, ControlSpec> {
  const { call } = useHuddleUi();
  const state = useCallState();
  const { useShareAudio, toggleScreenShare } = useHuddleUi();
  const audio = useShareAudio();
  const sharingAudio = state.screenSharing && audio;
  const connected = state.status === 'connected';
  const inRoom = connected && !!state.roomId;
  const run = (prefix: string, control: () => Promise<void> | void, canRetry = false) => {
    const start = () => {
      const fail = (error: unknown) => onControlError(prefix, error, canRetry ? start : undefined);
      try {
        void Promise.resolve(control()).catch(fail);
      } catch (error) {
        fail(error);
      }
    };
    return start;
  };
  const { openChannel, showSidebar, openFullCall, copyHuddleLink, useTopic } = useHuddleUi();
  const hasTopic = useTopic();
  const { document: doc } = useHuddleUi();
  const picker = (id: string) => ({ popoverTarget: id, onClick: () => doc.getElementById(id)?.showPopover() });
  const raised = state.raisedHands.has(state.localAttendeeId);
  return {
    pinMic: {
      label: state.micHint || (state.muted ? 'Unmute microphone' : 'Mute microphone'),
      icon: state.muted ? 'mic-off' : 'mic',
      pressed: state.muted && !state.micHint,
      tone: state.muted ? 'off' : 'default',
      disabled: !connected || Boolean(state.micHint),
      onClick: call.toggleMute,
    },
    pinCamera: {
      label: state.cameraOn ? 'Turn camera off' : 'Turn camera on',
      icon: state.cameraOn ? 'video' : 'video-off',
      pressed: state.cameraOn,
      tone: state.cameraOn ? 'active' : 'default',
      disabled: !connected || state.audioOnly,
      onClick: run(
        state.cameraOn ? "Couldn't turn off the camera" : "Couldn't turn on the camera",
        call.toggleCamera,
        !state.cameraOn,
      ),
    },
    pinShare: {
      sharingAudio,
      label: sharingAudio
        ? 'Stop sharing your screen and audio'
        : state.screenSharing
          ? 'Stop sharing your screen'
          : 'Share your screen',
      icon: state.screenSharing ? 'screen-share-off' : 'screen-share',
      pressed: state.screenSharing,
      tone: state.screenSharing ? 'active' : 'default',
      disabled: !connected || state.audioOnly,
      onClick: run(state.screenSharing ? "Couldn't stop sharing" : "Couldn't share your screen", toggleScreenShare),
    },
    pinCaptions: {
      label: state.captionsOn ? 'Turn off captions' : 'Turn on captions',
      icon: 'captions',
      pressed: state.captionsOn,
      tone: state.captionsOn ? 'active' : 'default',
      disabled: !connected,
      onClick: run(state.captionsOn ? "Couldn't turn off captions" : "Couldn't turn on captions", call.toggleCaptions),
    },
    pinHand: {
      label: raised ? 'Lower hand' : 'Raise hand',
      icon: 'hand',
      pressed: raised,
      tone: raised ? 'active' : 'default',
      disabled: !connected,
      onClick: run(raised ? "Couldn't lower your hand" : "Couldn't raise your hand", call.toggleHand),
    },
    pinAudioOnly: {
      label: state.audioOnly ? 'Leave audio-only mode' : 'Switch to audio only',
      icon: 'headphones',
      pressed: state.audioOnly,
      tone: state.audioOnly ? 'active' : 'default',
      disabled: !connected,
      onClick: run(
        state.audioOnly ? "Couldn't leave audio-only mode" : "Couldn't switch to audio-only mode",
        call.toggleAudioOnly,
      ),
    },
    pinStickers: {
      label: 'Stickers',
      icon: 'sticker',
      disabled: !inRoom,
      ...picker(dialogs.stickers),
      tone: state.stickers.has(state.localAttendeeId) ? 'active' : 'default',
    },
    pinReact: { label: 'Send a reaction', icon: 'smile', disabled: !inRoom, ...picker(dialogs.reaction) },
    pinTheme: { label: 'Choose a theme', icon: 'palette', disabled: !inRoom, onClick: dialogs.theme },
    pinThread: {
      label: 'Open thread',
      icon: 'message-square',
      disabled: !inRoom,
      onClick: run("Couldn't open the thread", async () => {
        openFullCall();
        await showSidebar('chat');
      }),
    },
    pinChannel: {
      label: 'Go to channel',
      icon: 'hash',
      disabled: !inRoom,
      onClick: run("Couldn't open the channel", openChannel),
    },
    pinLink: {
      label: 'Copy link',
      icon: 'link',
      disabled: !inRoom,
      onClick: run("Couldn't copy the link", () => copyHuddleLink(state.roomId)),
    },
    pinTopic: {
      label: hasTopic ? 'Edit topic' : 'Add a topic',
      icon: 'pencil',
      disabled: !inRoom,
      onClick: dialogs.topic,
    },
    pinInvite: { label: 'Add people', icon: 'user-plus', disabled: !inRoom, onClick: dialogs.invite },
    pinSettings: { label: 'Huddle settings', icon: 'settings', onClick: () => dialogs.settings() },
  };
}

interface SplitControlProps {
  menuLabel: string;
  tone: Tone;
  disabled?: boolean;
  menuClassName?: string;
  menu: (close: () => void) => React.ReactNode;
  children: React.ReactNode;
}

/** A control with a chevron beside it that opens a menu of its options. */
function SplitControl({ menuLabel, tone, disabled, menuClassName, menu, children }: SplitControlProps) {
  const { open, setOpen, ref } = usePopover();
  const toggle = React.useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <div ref={ref} className={`sbh-split sbh-split--${tone}`}>
      <button
        ref={toggle}
        type="button"
        className="sbh-split-toggle"
        aria-label={menuLabel}
        {...useControlTip(menuLabel)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chevron-up" size={16} />
      </button>
      {children}
      {open && (
        <Menu label={menuLabel} onClose={close} align="start" className={menuClassName}>
          {menu(close)}
        </Menu>
      )}
    </div>
  );
}

const METER_BARS = 5;

/** A microphone level as bars; `watch` starts reading it (0..1) and returns a function that stops. */
export function LevelBars({ watch }: { watch: ((onLevel: (level: number) => void) => () => void) | null }) {
  const [bars, setBars] = React.useState(0);
  React.useEffect(() => {
    if (!watch) return;
    const stop = watch((level) => setBars(Math.round(level * METER_BARS)));
    return () => {
      stop();
      setBars(0);
    };
  }, [watch]);
  return (
    <span className="sbh-level" aria-hidden="true">
      {Array.from({ length: METER_BARS }, (_, index) => (
        <i key={index} className={index < bars ? 'sbh-level-on' : undefined} />
      ))}
    </span>
  );
}

/** Your microphone's live level, muted or not, so you can check it hears you. */
function InputLevel() {
  const { call } = useHuddleUi();
  const connected = useCallState().status === 'connected';
  return <LevelBars watch={connected ? call.watchInputLevel : null} />;
}

export function SpeakerTest({
  sinkId,
  onControlError,
  full = false,
}: {
  sinkId: string;
  onControlError: ControlError;
  full?: boolean;
}) {
  const [playing, setPlaying] = React.useState(false);
  const test = async () => {
    setPlaying(true);
    try {
      await playTestTone(sinkId);
    } catch (error) {
      onControlError("Couldn't play the test sound", error);
    } finally {
      setPlaying(false);
    }
  };
  return (
    <button
      type="button"
      className={full ? 'c-button c-button--outline c-button--small' : 'sbh-menu-mini-button'}
      disabled={playing}
      aria-label="Play a test sound"
      onClick={() => void test()}
    >
      {playing ? 'Playing…' : full ? 'Test speaker' : 'Test'}
    </button>
  );
}

interface DevicePickerProps {
  label: string;
  icon: IconName;
  choices: AudioChoice[];
  selected: string;
  disabled: boolean;
  onChoose: (deviceId: string) => void;
  /** Reachable with Tab, outside a menu. */
  tabbable?: boolean;
  /** Shown before the chevron, such as a level meter. */
  adornment?: React.ReactNode;
}

/** One row showing the current device; it opens a dropdown of the devices. */
export function DevicePicker({
  label,
  icon,
  choices,
  selected,
  disabled,
  onChoose,
  tabbable,
  adornment,
}: DevicePickerProps) {
  return (
    <Dropdown
      label={label}
      icon={icon}
      options={choices.map((choice) => ({ value: choice.deviceId, label: choice.label }))}
      selected={selected}
      disabled={disabled}
      onChoose={onChoose}
      tabbable={tabbable}
      adornment={adornment}
    />
  );
}

function NoiseSuppressionSwitch() {
  const { useNoiseSuppression, setNoiseSuppression } = useHuddleUi();
  const state = useCallState();
  const preferences = usePreferences();
  const mode = useNoiseSuppression();
  const on = mode !== 'off';
  const fellBack = state.status === 'connected' && state.audioProcessing.fallback !== '';
  const detail = !on ? 'Off' : mode === 'voiceFocus' && !fellBack ? 'Voice Focus' : 'Browser';
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      className="sbh-menu-item sbh-menu-switch"
      disabled={Boolean(state.micHint)}
      tabIndex={-1}
      onClick={() => setNoiseSuppression(toggledNoiseSuppression(mode, preferences.noiseSuppressionOn))}
      title={fellBack ? "Voice Focus isn't available here, so the browser's noise suppression is used." : undefined}
    >
      <span className="sbh-menu-label">
        Noise suppression <span className="sbh-menu-detail">{detail}</span>
      </span>
      <span className="sbh-switch" aria-hidden="true" />
    </button>
  );
}

function AudioMenu({
  close,
  onControlError,
  dialogs,
}: {
  close: () => void;
  onControlError: ControlError;
  dialogs: CallDialogs;
}) {
  const { options, choose } = useAudioDevices(onControlError);
  const { micHint } = useCallState();
  const picker = (kind: 'audioinput' | 'audiooutput', label: string, icon: IconName) => {
    const { choices, selected, disabled } = options(kind);
    return (
      <DevicePicker
        label={label}
        icon={icon}
        choices={choices}
        selected={selected}
        disabled={disabled}
        onChoose={(deviceId) => void choose(kind, deviceId)}
      />
    );
  };
  return (
    <>
      <div className="sbh-menu-section">
        <div className="sbh-menu-section-label">
          <span>Microphone</span>
          {!micHint && <InputLevel />}
        </div>
        {micHint && <span className="sbh-hint">{micHint}</span>}
        {picker('audioinput', 'Microphone', 'mic')}
      </div>
      <div className="sbh-menu-section">
        <div className="sbh-menu-section-label">
          <span>Speaker</span>
          <SpeakerTest sinkId={options('audiooutput').selected} onControlError={onControlError} />
        </div>
        {picker('audiooutput', 'Speaker', 'volume')}
      </div>
      <div className="sbh-menu-section">
        <NoiseSuppressionSwitch />
        <MenuItem
          label="Audio settings"
          icon="settings"
          onSelect={() => {
            close();
            dialogs.settings('Audio');
          }}
        />
      </div>
    </>
  );
}
function MicControl({
  spec,
  onControlError,
  dialogs,
}: {
  spec: ControlSpec;
  onControlError: ControlError;
  dialogs: CallDialogs;
}) {
  return (
    <SplitControl
      menuLabel="Audio options"
      menuClassName="sbh-menu--audio"
      tone={spec.tone ?? 'default'}
      menu={(close) => <AudioMenu close={close} onControlError={onControlError} dialogs={dialogs} />}
    >
      <ControlButton {...spec} />
    </SplitControl>
  );
}

/** The camera menu's body; mounted only while the menu is open, so its preview runs only then. */
export function CameraMenu({
  panel = false,
  close,
  onControlError,
  dialogs,
}: {
  panel?: boolean;
  close: () => void;
  onControlError: ControlError;
  dialogs: Pick<CallDialogs, 'settings'>;
}) {
  const { call, useBackgroundImages, addBackgroundImage, removeBackgroundImage } = useHuddleUi();
  const state = useCallState();
  const preferences = usePreferences();
  const images = useBackgroundImages();
  const mirror = useHuddleUi().useSettings().mirrorPreview;
  const [busy, setBusy] = React.useState(false);
  const effects = effectChoices(preferences.effects);
  const effect = findEffect(preferences.effects, preferences.effectId);
  const plan = call.videoPlan();
  const localTile = state.tiles.find((tile) => tile.isLocal && !tile.isContent);
  const live = (state.cameraOn && localTile && call.tileStream(localTile.tileId)) || null;
  const preview = usePreviewStream(plan, live);
  const devices = useMediaDevices(onControlError, preview.stream);
  const cameras = videoInputChoices(devices);
  const camera = selectedVideoInput(cameras, preferences.videoInputId);
  const blocker = backgroundBlocker(effect);
  const note = blocker || backgroundFailure(preview.error);
  const openVideoSettings = () => {
    close();
    dialogs.settings('Video');
  };

  const change = async (prefix: string, apply: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await apply();
    } catch (error) {
      onControlError(prefix, error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="sbh-camera-preview">
        <PreviewVideo stream={preview.stream} mirrored={mirror && !plan.effect} className="sbh-camera-preview-video" />
        {preview.error && !preview.stream && <p className="sbh-camera-preview-error">{preview.error.message}</p>}
      </div>
      <div className="sbh-menu-section">
        <div className="sbh-menu-section-label">
          <span>Camera</span>
        </div>
        <DevicePicker
          label="Camera"
          tabbable={panel}
          icon="video"
          choices={cameras}
          selected={camera}
          disabled={busy}
          onChoose={(deviceId) => void change("Couldn't switch cameras", () => call.selectVideoInput(deviceId))}
        />
      </div>
      <div className="sbh-menu-section">
        <BackgroundTiles
          images={images}
          note={note}
          selected={blocker ? 'none' : preferences.background}
          disabled={busy || !!blocker}
          onMore={panel ? undefined : openVideoSettings}
          onChoose={(background) =>
            void change("Couldn't change your background", () => call.setBackground(background))
          }
          onAdd={(file) =>
            void change("Couldn't add that background", async () => {
              const id = await addBackgroundImage(file);
              await call.setBackground(id);
            })
          }
          onRemove={(id) => void change("Couldn't remove that background", () => removeBackgroundImage(id))}
        />
      </div>
      <div className="sbh-menu-section">
        <div className="sbh-menu-section-label">
          <span>Effect</span>
        </div>
        <EffectPicker
          choices={effects}
          selected={effect?.id ?? null}
          disabled={busy}
          onChoose={(effectId) => void change("Couldn't switch your video effect", () => call.setEffect(effectId))}
          onEdit={() => {
            close();
            dialogs.settings('Effects');
          }}
        />
      </div>
      {!panel && (
        <div className="sbh-menu-section">
          <MenuItem label="Video settings" icon="settings" onSelect={openVideoSettings} />
        </div>
      )}
    </>
  );
}

function CameraControl({
  spec,
  onControlError,
  dialogs,
}: {
  spec: ControlSpec;
  onControlError: ControlError;
  dialogs: CallDialogs;
}) {
  return (
    <SplitControl
      menuLabel="Video options"
      menuClassName="sbh-menu--audio sbh-menu--camera"
      tone={spec.tone ?? 'default'}
      menu={(close) => <CameraMenu close={close} onControlError={onControlError} dialogs={dialogs} />}
    >
      <ControlButton {...spec} />
    </SplitControl>
  );
}

function LinuxAudioSource() {
  const { useSettings, linuxAudioApps, setSetting } = useHuddleUi();
  const { linuxShareApp } = useSettings();
  const [apps, setApps] = React.useState<{ label: string; value: string }[] | null>();
  React.useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const next = await linuxAudioApps().catch(() => null);
      if (closed) return;
      setApps(next);
      timer = setTimeout(refresh, 2000);
    };
    void refresh();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [linuxAudioApps]);
  const unavailable = linuxShareApp && apps && !apps.some((a) => a.value === linuxShareApp);
  return (
    <div className="sbh-menu-section sbh-share-source">
      <span className="sbh-menu-section-label">Audio source</span>
      <Dropdown
        label="Audio source"
        selected={linuxShareApp}
        placeholder={apps ? 'App unavailable' : 'Loading…'}
        options={[{ value: '', label: 'Desktop' }, ...(apps ?? [])]}
        onChoose={(value) => void setSetting('linuxShareApp', value)}
      />
      <span className="sbh-hint">
        {apps === null
          ? 'Audio unavailable. Check pactl, parec and your audio service.'
          : unavailable
            ? 'Silent until this app plays audio again.'
            : linuxShareApp
              ? 'Only this app’s audio is shared.'
              : 'All apps except Slick and Slack, even when sharing a window.'}
      </span>
    </div>
  );
}

function ShareMenu({ close, dialogs }: { close: () => void; dialogs: CallDialogs }) {
  const { desktop, useSettings, setSetting } = useHuddleUi();
  const { shareAudio } = useSettings();
  const linux = desktop && navigator.platform.startsWith('Linux');
  return (
    <>
      <button
        type="button"
        role="menuitemcheckbox"
        className="sbh-menu-item sbh-menu-switch"
        tabIndex={-1}
        aria-checked={shareAudio}
        onClick={() => void setSetting('shareAudio', !shareAudio)}
      >
        <span className="sbh-menu-icon">
          <Icon name="volume" size={16} />
        </span>
        <span className="sbh-menu-label">Include audio</span>
        <span className="sbh-switch" aria-hidden="true" />
      </button>
      {linux && shareAudio && <LinuxAudioSource />}
      <MenuSeparator />
      <MenuItem
        icon="settings"
        label="Screen sharing settings"
        onSelect={() => {
          close();
          dialogs.settings('Screen sharing');
        }}
      />
    </>
  );
}

function LeaveButton() {
  const { call } = useHuddleUi();
  return <ControlButton label="Leave huddle" icon="phone-off" tone="danger" onClick={() => void call.leave()} />;
}

interface MoreMenuProps extends ControlsProps {
  onMenuChange?: (open: boolean) => void;
  specs: Record<ToolbarButton, ControlSpec>;
  keys: ToolbarButton[];
  /** The huddle card's square buttons rather than the toolbar's round ones. */
  card?: boolean;
}

export function MoreMenu({ specs, keys, card = false, dialogs, onControlError, onMenuChange }: MoreMenuProps) {
  const [picker, setPicker] = React.useState<ToolbarButton | null>(null);
  const { setSetting, useSettings, call } = useHuddleUi();
  const { allowDrawing } = useSettings();
  const sharing = useCallState().screenSharing;
  const drawing = React.useSyncExternalStore(call.annotations.pen.subscribe, call.annotations.pen.get);
  const overlay = React.useSyncExternalStore(call.annotations.overlay.subscribe, call.annotations.overlay.get);
  const devices: ToolbarButton[] = ['pinMic', 'pinCamera', 'pinShare'];
  const deviceLabel = (key: ToolbarButton) =>
    key === 'pinMic' ? 'Audio options' : key === 'pinCamera' ? 'Video options' : 'Screen sharing options';
  const options = card ? [...devices, ...keys.filter((key) => !devices.includes(key))] : keys;

  const { open, setOpen, ref } = usePopover();
  React.useLayoutEffect(() => onMenuChange?.(open), [open, onMenuChange]);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div ref={ref} className="sbh-menu-anchor">
      <button
        ref={trigger}
        type="button"
        className={card ? 'sbh-card-action' : 'sbh-control sbh-control--default'}
        {...useControlTip('More options')}
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setPicker(null);
          setOpen(!open);
        }}
      >
        <Icon name="ellipsis" size={card ? 18 : 20} />
      </button>
      {open && (
        <Menu
          key={picker ?? 'more'}
          label={picker ? deviceLabel(picker) : 'More options'}
          onClose={picker ? () => setPicker(null) : close}
          align={card ? 'end' : 'center'}
          className={picker ? 'sbh-menu--audio sbh-menu--camera' : ''}
        >
          {picker ? (
            <>
              <MenuItem label="More options" icon="back" onSelect={() => setPicker(null)} />
              {picker === 'pinShare' ? (
                <ShareMenu close={close} dialogs={dialogs} />
              ) : picker === 'pinMic' ? (
                <AudioMenu {...{ close, dialogs, onControlError }} />
              ) : (
                <CameraMenu {...{ close, dialogs, onControlError }} />
              )}
            </>
          ) : (
            <>
              {sharing && (
                <MenuItem
                  role="menuitemcheckbox"
                  checked={allowDrawing}
                  label={settings.allowDrawing.label}
                  onSelect={() => {
                    close();
                    void setSetting('allowDrawing', !allowDrawing);
                  }}
                />
              )}
              {sharing && overlay && allowDrawing && card && (
                <MenuItem
                  icon="pencil"
                  label={drawing ? 'Stop drawing' : 'Draw on my screen'}
                  onSelect={() => {
                    close();
                    call.annotations.pen.set(!drawing);
                  }}
                />
              )}
              {options.map((key) => {
                const spec = specs[key];
                const label = deviceLabel(key);
                if (!keys.includes(key))
                  return (
                    <MenuItem
                      key={key}
                      label={label}
                      icon={key === 'pinMic' ? 'volume' : key === 'pinShare' ? 'screen-share' : 'video'}
                      onSelect={() => setPicker(key)}
                    />
                  );
                return (
                  <div key={key} className="sbh-action-row">
                    <MenuItem
                      label={spec.label}
                      icon={spec.icon}
                      disabled={spec.disabled}
                      onSelect={() => {
                        close();
                        spec.onClick();
                      }}
                    />
                    {devices.includes(key) && (
                      <button
                        type="button"
                        role="menuitem"
                        tabIndex={-1}
                        aria-label={label}
                        title={label}
                        className="sbh-icon-button"
                        onClick={() => setPicker(key)}
                      >
                        <Icon name="next" size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </Menu>
      )}
    </div>
  );
}

interface ControlsProps {
  onControlError: ControlError;
  dialogs: CallDialogs;
}

export function Controls({
  onControlError,
  dialogs,
  width,
  narrow,
  small,
}: ControlsProps & { width: number; narrow: boolean; small: boolean }) {
  const { useSettings, useSidebar } = useHuddleUi();
  const cfg = useSettings();
  const page = useSidebar();
  const tabs = [
    cfg.sidebarChat || page === 'chat',
    cfg.sidebarPeople || page === 'people',
    cfg.sidebarCaptions || page === 'captions',
    cfg.sidebarNotes || page === 'notes',
  ].filter(Boolean).length;
  const available = narrow ? width - 24 : width - 36 - 40 - Math.max(0, tabs * 54 - 10);
  const primary = fitToolbar(visibleButtons(cfg), available, small);
  const specs = useControlSpecs(onControlError, dialogs);

  const secondary = buttonKeys.filter((key) => !primary.includes(key));

  const render = (key: ToolbarButton) => {
    if (key === 'pinMic')
      return <MicControl key={key} spec={specs[key]} onControlError={onControlError} dialogs={dialogs} />;
    if (key === 'pinCamera')
      return <CameraControl key={key} spec={specs[key]} onControlError={onControlError} dialogs={dialogs} />;
    if (key === 'pinShare')
      return (
        <SplitControl
          key={key}
          menuLabel="Screen sharing options"
          tone={specs.pinShare.tone ?? 'default'}
          menuClassName="sbh-menu--share"
          menu={(close) => <ShareMenu close={close} dialogs={dialogs} />}
        >
          <ControlButton {...specs.pinShare} />
        </SplitControl>
      );
    return <ControlButton key={key} {...specs[key]} />;
  };

  return (
    <div className="sbh-controls" role="toolbar" aria-label="Huddle controls">
      {primary.map(render)}
      {secondary.length > 0 && (
        <MoreMenu specs={specs} keys={secondary} dialogs={dialogs} onControlError={onControlError} />
      )}
      <LeaveButton />
    </div>
  );
}

export function SidebarTabs({ onControlError }: { onControlError: ControlError }) {
  const { useSidebar, showSidebar, useSettings } = useHuddleUi();
  const cfg = useSettings();
  const state = useCallState();
  const page = useSidebar();
  const unread = useThreadUnread();
  const [opening, setOpening] = React.useState(false);
  const connected = state.status === 'connected';
  const show = async (next: SidebarPage) => {
    setOpening(true);
    try {
      await showSidebar(page === next ? null : next);
    } catch (error) {
      onControlError(next === 'chat' ? "Couldn't open the huddle thread" : "Couldn't open the sidebar", error);
    } finally {
      setOpening(false);
    }
  };
  const newReplies = unread === 1 ? '1 new reply' : `${unread} new replies`;
  return (
    <div className="sbh-controls sbh-sidebar-tabs" role="toolbar" aria-label="Sidebar">
      {(cfg.sidebarChat || page === 'chat') && (
        <ControlButton
          label={page === 'chat' ? 'Hide chat' : unread ? `Show chat (${newReplies})` : 'Show chat'}
          icon="message-square"
          pressed={page === 'chat'}
          tone={page === 'chat' ? 'active' : 'default'}
          badge={unread}
          disabled={opening || !connected || !state.roomId}
          onClick={() => void show('chat')}
        />
      )}
      {(cfg.sidebarPeople || page === 'people') && (
        <ControlButton
          label={page === 'people' ? 'Hide people' : 'Show people'}
          icon="users"
          pressed={page === 'people'}
          tone={page === 'people' ? 'active' : 'default'}
          badge={connected ? callAttendees(state).length : false}
          badgeKind="count"
          disabled={!connected}
          onClick={() => void show('people')}
        />
      )}
      {(cfg.sidebarCaptions || page === 'captions') && (
        <ControlButton
          label={page === 'captions' ? 'Hide caption history' : 'Show caption history'}
          icon="scroll-text"
          pressed={page === 'captions'}
          tone={page === 'captions' ? 'active' : 'default'}
          disabled={!connected}
          onClick={() => void show('captions')}
        />
      )}
      {(cfg.sidebarNotes || page === 'notes') && (
        <ControlButton
          label={page === 'notes' ? 'Hide meeting notes' : 'Take meeting notes'}
          icon="notes"
          pressed={page === 'notes'}
          tone={page === 'notes' ? 'active' : 'default'}
          disabled={opening || !connected || !state.roomId}
          onClick={() => void show('notes')}
        />
      )}
    </div>
  );
}
