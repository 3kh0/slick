// Before starting or joining a huddle: a preview of you, microphone and
// speaker, and Start / Join with a menu of where the huddle opens.

import type { SlackMember } from '$slick';
import { createLevelMeter } from '../media/audioDevices.ts';
import { BackgroundUnavailable } from '../media/backgrounds.ts';
import { ShaderCompileError } from '../media/shaderSource.ts';
import { selectedVideoInput, videoInputChoices, type VideoPlan } from '../media/videoEffects.ts';
import { micConstraints } from '../media/voiceFocus.ts';
import { nextFocusIndex, PLACEMENT_CHOICES, popoverPosition, whoIsHere, type PopoverPosition } from '../prejoin.ts';
import { audioChoices, canChooseDevice, selectedChoice, useMediaDevices } from './AudioSettings.tsx';
import type { LayoutSetting } from './callNavigation.ts';
import { avatarHue, avatarInitials, memberDisplayName, memberPhotoUrl } from './callText.ts';
import { DevicePicker, LevelBars } from './Controls.tsx';
import { Icon } from './icons.tsx';
import { Menu, MenuItem, usePopover } from './Menu.tsx';
import { PreviewVideo, usePreviewStream } from './VideoSettings.tsx';

export interface PrejoinChoice {
  muted: boolean;
  cameraOn: boolean;
  audioInputId: string;
  audioOutputId: string;
  videoInputId: string;
  layout: LayoutSetting;
  /** Move the huddle off your other device instead of joining on both. */
  switchDevice: boolean;
}

export interface PrejoinProps {
  cameraOn?: boolean;
  mirror?: boolean;
  largeChannel?: boolean;
  /** "#general", or a DM partner's name. */
  conversation: string;
  selfId: string;
  muted: boolean;
  /** You're in this huddle on another device already. */
  otherDevice?: boolean;
  /** The "Open huddles as" setting, which Start uses. */
  defaultLayout: LayoutSetting;
  audioInputId?: string;
  audioOutputId?: string;
  videoInputId?: string;
  /** Your video (background and effect from the camera menu) with a given camera. */
  videoPlan: (videoInputId: string) => VideoPlan;
  /** Who's in the huddle already (a hook); empty when there's none to join. */
  useParticipants: () => string[];
  useMember: (userId: string) => SlackMember | undefined;
  onOpenProfile: (userId: string) => void;
  /** The Huddle button it opens from; centered without one. */
  anchor: Element | null;
  onStart: (choice: PrejoinChoice) => void;
  /** `restoreFocus` when cancelled from the keyboard. */
  onCancel: (restoreFocus: boolean) => void;
}

const CONTROLS = 'button:not(:disabled)';
// The headphones half of Slack's Huddle button group; the other half is its options chevron.
const START_BUTTON = '[class*="huddle_channel_header_button__start_button"]';

function Avatar({ userId, useMember, size }: { userId: string; useMember: PrejoinProps['useMember']; size: number }) {
  const member = useMember(userId);
  const name = memberDisplayName(member);
  const photoUrl = memberPhotoUrl(member);
  const [failed, setFailed] = React.useState('');
  return (
    <span
      className="sbh-prejoin-avatar"
      style={{ width: size, height: size, background: `hsl(${avatarHue(userId || name)} 45% 38%)` }}
      aria-hidden="true"
    >
      {photoUrl && failed !== photoUrl ? (
        <img src={photoUrl} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(photoUrl)} />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.34) }}>{avatarInitials(name)}</span>
      )}
    </span>
  );
}

function WhoIsHere({
  ids,
  useMember,
  onOpenProfile,
}: {
  ids: string[];
  useMember: PrejoinProps['useMember'];
  onOpenProfile: (userId: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="sbh-prejoin-who">
      <button
        type="button"
        className="sbh-prejoin-who-toggle"
        aria-expanded={open}
        title={open ? 'Hide who’s here' : 'Show who’s here'}
        onClick={() => setOpen(!open)}
      >
        <span className="sbh-prejoin-stack">
          {ids.slice(0, 3).map((id) => (
            <Avatar key={id} userId={id} useMember={useMember} size={22} />
          ))}
        </span>
        <span className="sbh-prejoin-who-text">
          <Names ids={ids} useMember={useMember} />
        </span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <ul className="sbh-prejoin-people">
          {ids.map((id) => (
            <li key={id}>
              <Person userId={id} useMember={useMember} onOpen={() => onOpenProfile(id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Person({
  userId,
  useMember,
  onOpen,
}: {
  userId: string;
  useMember: PrejoinProps['useMember'];
  onOpen: () => void;
}) {
  const name = memberDisplayName(useMember(userId));
  return (
    <button type="button" className="sbh-prejoin-person" title={`Open ${name}’s profile`} onClick={onOpen}>
      <Avatar userId={userId} useMember={useMember} size={24} />
      <span>{name}</span>
    </button>
  );
}

/** The first two names (each its own hook call), then a count of the rest. */
function Names({ ids, useMember }: { ids: string[]; useMember: PrejoinProps['useMember'] }) {
  const first = memberDisplayName(useMember(ids[0] ?? ''));
  const second = memberDisplayName(useMember(ids[1] ?? ''));
  return <>{whoIsHere([first, second, ...ids.slice(2)].slice(0, ids.length))}</>;
}

/** Your microphone, open while it's on, so the meter shows it hears you. */
export function useMicLevel(
  on: boolean,
  deviceId: string,
  onError: (message: string) => void,
  preview?: React.RefObject<MediaStream | null>,
) {
  const [meter] = React.useState(createLevelMeter);
  React.useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let active = true;
    navigator.mediaDevices.getUserMedia({ audio: micConstraints(deviceId, 'browser'), video: false }).then(
      (opened) => {
        if (!active) return opened.getTracks().forEach((track) => track.stop());
        stream = opened;
        if (preview) preview.current = opened;
        meter.setStream(opened);
      },
      (error) => active && onError(`Couldn't open the microphone: ${(error as Error).message}`),
    );
    return () => {
      active = false;
      meter.setStream(null);
      if (preview) preview.current = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [on, deviceId, meter, onError, preview]);
  return on ? meter.watch : null;
}

/** Your video as the huddle would get it, while the camera is on. */
function CameraPreview({
  plan,
  onError,
  mirror,
}: {
  mirror: boolean;
  plan: VideoPlan;
  onError: (error: Error) => void;
}) {
  const { stream, error } = usePreviewStream(plan, null);
  React.useEffect(() => {
    if (error) onError(error);
  }, [error, onError]);
  return <PreviewVideo stream={stream} mirrored={mirror && !plan.effect} className="sbh-prejoin-video" />;
}

export function PrejoinPopover({
  conversation,
  selfId,
  muted: initiallyMuted,
  cameraOn: initialCamera = false,
  mirror = true,
  largeChannel = false,
  otherDevice = false,
  defaultLayout,
  audioInputId: savedInput,
  audioOutputId: savedOutput,
  videoInputId: savedCamera,
  videoPlan,
  useParticipants,
  useMember,
  onOpenProfile,
  anchor,
  onStart,
  onCancel,
}: PrejoinProps) {
  const participants = useParticipants();
  const joining = participants.length > 0;
  const action = joining ? 'Join huddle' : 'Start huddle';
  const [micOn, setMicOn] = React.useState(!initiallyMuted);
  const [cameraOn, setCameraOn] = React.useState(initialCamera);
  const [switchDevice, setSwitchDevice] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const reportDevices = React.useCallback(() => setNotice("Couldn't list your devices."), []);
  const devices = useMediaDevices(reportDevices, cameraOn);
  const inputs = audioChoices(devices, 'audioinput');
  const outputs = audioChoices(devices, 'audiooutput');
  const [input, setInput] = React.useState(savedInput);
  const [output, setOutput] = React.useState(savedOutput);
  const inputId = selectedChoice(inputs, input);
  const outputId = selectedChoice(outputs, output);
  const cameras = videoInputChoices(devices);
  const [camera, setCamera] = React.useState(savedCamera);
  const cameraId = selectedVideoInput(cameras, camera);
  const plan = React.useMemo(() => videoPlan(cameraId), [videoPlan, cameraId]);
  const micError = React.useCallback((message: string) => {
    setMicOn(false);
    setNotice(message);
  }, []);
  const cameraError = React.useCallback((error: Error) => {
    // A background or effect that can't run leaves the camera on, just without it.
    if (!(error instanceof BackgroundUnavailable || error instanceof ShaderCompileError)) setCameraOn(false);
    setNotice(error.message);
  }, []);
  const watchLevel = useMicLevel(micOn, inputId, micError);

  const ref = React.useRef<HTMLDivElement>(null);
  const startButton = React.useRef<HTMLButtonElement>(null);
  const menu = usePopover();
  const caret = React.useRef<HTMLButtonElement>(null);
  const [position, setPosition] = React.useState<PopoverPosition | null>(null);

  React.useLayoutEffect(() => {
    const element = ref.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return;
    // Opening a device list makes it taller; that shouldn't move it off its button.
    let height = 0;
    const place = () => {
      const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
      const icon = rect && anchor?.querySelector(START_BUTTON)?.getBoundingClientRect();
      height = height ? Math.min(height, element.offsetHeight) : element.offsetHeight;
      const next = popoverPosition(
        rect && { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        { width: element.offsetWidth, height },
        { width: view.innerWidth, height: view.innerHeight },
        icon ? { left: icon.left, top: icon.top, width: icon.width, height: icon.height } : null,
      );
      setPosition((previous) => (previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
    };
    place();
    const observer = new view.ResizeObserver(place);
    observer.observe(element);
    view.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      view.removeEventListener('resize', place);
    };
  }, [anchor]);

  // Hidden until it's placed, and hidden buttons can't take focus.
  const placed = position !== null;
  React.useEffect(() => {
    if (placed) startButton.current?.focus({ preventScroll: true });
  }, [placed]);

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const doc = element.ownerDocument;
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      // The Huddle button itself toggles the popover through Slack's own flow.
      if (!element.contains(target) && !anchor?.contains(target)) onCancel(false);
    };
    doc.addEventListener('pointerdown', dismiss, true);
    return () => doc.removeEventListener('pointerdown', dismiss, true);
  }, [anchor, onCancel]);

  const start = (layout: LayoutSetting) =>
    onStart({
      muted: !micOn,
      cameraOn,
      audioInputId: inputId,
      audioOutputId: outputId,
      videoInputId: cameraId,
      layout,
      switchDevice: otherDevice && switchDevice,
    });

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Slack's own shortcuts (Escape marks the channel read, arrows move between messages) stay out of it.
    event.stopPropagation();
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel(true);
      return;
    }
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(CONTROLS)];
    const current = controls.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
    const next = nextFocusIndex(current, controls.length, event.key, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    controls[next]?.focus();
  };

  const centered = position?.kind === 'centered';
  const style: React.CSSProperties =
    position?.kind === 'anchored'
      ? { left: position.left, top: position.top }
      : position
        ? {}
        : { visibility: 'hidden', left: 0, top: 0 };
  const speakerSupported = canChooseDevice('audiooutput');

  return (
    <>
      {centered && <div className="sbh-prejoin-backdrop" />}
      <div
        ref={ref}
        className={`sbh-prejoin${centered ? ' sbh-prejoin--centered' : ''}`}
        role="dialog"
        aria-label={`${joining ? 'Join the huddle' : 'Start a huddle'} in ${conversation}`}
        style={style}
        onKeyDown={onKeyDown}
      >
        {position?.kind === 'anchored' && (
          <span className="sbh-prejoin-arrow" style={{ left: position.arrowLeft }} aria-hidden="true" />
        )}
        {!joining && largeChannel && (
          <div className="sbh-hint">Everyone in this large channel can see and join your huddle.</div>
        )}
        {centered && <div className="sbh-prejoin-title">Huddle in {conversation}</div>}
        <div className="sbh-prejoin-preview">
          {cameraOn ? (
            <CameraPreview mirror={mirror} plan={plan} onError={cameraError} />
          ) : (
            <Avatar userId={selfId} useMember={useMember} size={64} />
          )}
          <div className="sbh-prejoin-toggles">
            <button
              type="button"
              className={`sbh-prejoin-toggle${micOn ? '' : ' sbh-prejoin-toggle--off'}`}
              aria-pressed={!micOn}
              aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
              title={micOn ? 'Mute microphone' : 'Unmute microphone'}
              onClick={() => setMicOn(!micOn)}
            >
              <Icon name={micOn ? 'mic' : 'mic-off'} size={18} />
            </button>
            <button
              type="button"
              className={`sbh-prejoin-toggle${cameraOn ? '' : ' sbh-prejoin-toggle--off'}`}
              aria-pressed={cameraOn}
              aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
              title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
              onClick={() => {
                setNotice('');
                setCameraOn(!cameraOn);
              }}
            >
              <Icon name={cameraOn ? 'video' : 'video-off'} size={18} />
            </button>
          </div>
        </div>
        {joining && <WhoIsHere ids={participants} useMember={useMember} onOpenProfile={onOpenProfile} />}
        {otherDevice && (
          <button
            type="button"
            role="switch"
            aria-checked={switchDevice}
            className="sbh-prejoin-switch"
            onClick={() => setSwitchDevice(!switchDevice)}
          >
            <span>Switch to this device</span>
            <span className="sbh-switch" aria-hidden="true" />
          </button>
        )}
        <div className="sbh-prejoin-devices">
          {cameraOn && (
            <DevicePicker
              label="Camera"
              icon="video"
              choices={cameras}
              selected={cameraId}
              disabled={false}
              tabbable
              onChoose={(deviceId) => {
                setNotice('');
                setCamera(deviceId);
              }}
            />
          )}
          <DevicePicker
            label="Microphone"
            icon="mic"
            choices={inputs}
            selected={inputId}
            disabled={false}
            tabbable
            adornment={<LevelBars watch={watchLevel} />}
            onChoose={(deviceId) => {
              setNotice('');
              setInput(deviceId);
            }}
          />
          <DevicePicker
            label="Speaker"
            icon="volume"
            choices={outputs}
            selected={outputId}
            disabled={!speakerSupported}
            tabbable
            onChoose={setOutput}
          />
        </div>
        {notice && (
          <p className="sbh-prejoin-notice" role="alert">
            {notice}
          </p>
        )}
        <div ref={menu.ref} className="sbh-prejoin-actions">
          <button ref={startButton} type="button" className="sbh-prejoin-start" onClick={() => start(defaultLayout)}>
            <Icon name="headphones" size={16} />
            {action}
          </button>
          <button
            ref={caret}
            type="button"
            className="sbh-prejoin-caret"
            aria-label={`${action} in…`}
            title={`${action} in…`}
            aria-haspopup="menu"
            aria-expanded={menu.open}
            onClick={() => menu.setOpen(!menu.open)}
          >
            <Icon name="chevron-down" size={16} />
          </button>
          {menu.open && (
            <Menu
              label={`${action} in`}
              align="end"
              className="sbh-prejoin-menu"
              onClose={() => {
                menu.setOpen(false);
                caret.current?.focus();
              }}
            >
              {PLACEMENT_CHOICES.map((choice) => (
                <MenuItem
                  key={choice.layout}
                  role="menuitemradio"
                  label={choice.label}
                  checked={choice.layout === defaultLayout}
                  onSelect={() => start(choice.layout)}
                />
              ))}
            </Menu>
          )}
        </div>
      </div>
    </>
  );
}
