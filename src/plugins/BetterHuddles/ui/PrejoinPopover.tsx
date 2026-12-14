// Before starting or joining a huddle: a preview of you, microphone and
// speaker, and Start / Join with a menu of where the huddle opens.

import type { SlackMember } from '$slick';
import { createLevelMeter } from '../media/audioDevices.ts';
import { micConstraints } from '../media/voiceFocus.ts';
import { nextFocusIndex, PLACEMENT_CHOICES, popoverPosition, whoIsHere, type PopoverPosition } from '../prejoin.ts';
import { audioChoices, canChooseDevice, selectedChoice, useMediaDevices } from './AudioSettings.tsx';
import type { LayoutSetting } from './callNavigation.ts';
import { avatarHue, avatarInitials, memberDisplayName, memberPhotoUrl } from './callText.ts';
import { DevicePicker, LevelBars } from './Controls.tsx';
import { Icon } from './icons.tsx';
import { Menu, MenuItem, usePopover } from './Menu.tsx';

export interface PrejoinChoice {
  muted: boolean;
  cameraOn: boolean;
  audioInputId: string;
  audioOutputId: string;
  layout: LayoutSetting;
}

export interface PrejoinProps {
  /** "#general", or a DM partner's name. */
  conversation: string;
  selfId: string;
  muted: boolean;
  /** The "Open huddles as" setting, which Start uses. */
  defaultLayout: LayoutSetting;
  audioInputId?: string;
  audioOutputId?: string;
  /** Who's in the huddle already (a hook); empty when there's none to join. */
  useParticipants: () => string[];
  useMember: (userId: string) => SlackMember | undefined;
  /** The Huddle button it opens from; centered without one. */
  anchor: Element | null;
  onStart: (choice: PrejoinChoice) => void;
  /** `restoreFocus` when cancelled from the keyboard. */
  onCancel: (restoreFocus: boolean) => void;
}

const CONTROLS = 'button:not(:disabled)';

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

function WhoIsHere({ ids, useMember }: { ids: string[]; useMember: PrejoinProps['useMember'] }) {
  return (
    <div className="sbh-prejoin-who">
      <span className="sbh-prejoin-stack">
        {ids.slice(0, 3).map((id) => (
          <Avatar key={id} userId={id} useMember={useMember} size={22} />
        ))}
      </span>
      <span className="sbh-prejoin-who-text">
        <Names ids={ids} useMember={useMember} />
      </span>
    </div>
  );
}

/** The first two names (each its own hook call), then a count of the rest. */
function Names({ ids, useMember }: { ids: string[]; useMember: PrejoinProps['useMember'] }) {
  const first = memberDisplayName(useMember(ids[0] ?? ''));
  const second = memberDisplayName(useMember(ids[1] ?? ''));
  return <>{whoIsHere([first, second, ...ids.slice(2)].slice(0, ids.length))}</>;
}

/** Your microphone, open while it's on, so the meter shows it hears you. */
function useMicLevel(on: boolean, deviceId: string, onError: (message: string) => void) {
  const [meter] = React.useState(createLevelMeter);
  React.useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let active = true;
    navigator.mediaDevices.getUserMedia({ audio: micConstraints(deviceId, 'browser'), video: false }).then(
      (opened) => {
        if (!active) return opened.getTracks().forEach((track) => track.stop());
        stream = opened;
        meter.setStream(opened);
      },
      (error) => active && onError(`Couldn't open the microphone: ${(error as Error).message}`),
    );
    return () => {
      active = false;
      meter.setStream(null);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [on, deviceId, meter, onError]);
  return on ? meter.watch : null;
}

function CameraPreview({ onError }: { onError: (message: string) => void }) {
  const video = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    let stream: MediaStream | null = null;
    let active = true;
    navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(
      (opened) => {
        if (!active) return opened.getTracks().forEach((track) => track.stop());
        stream = opened;
        if (video.current) video.current.srcObject = opened;
      },
      (error) => active && onError(`Couldn't turn on the camera: ${(error as Error).message}`),
    );
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onError]);
  return <video ref={video} className="sbh-prejoin-video" autoPlay muted playsInline />;
}

export function PrejoinPopover({
  conversation,
  selfId,
  muted: initiallyMuted,
  defaultLayout,
  audioInputId: savedInput,
  audioOutputId: savedOutput,
  useParticipants,
  useMember,
  anchor,
  onStart,
  onCancel,
}: PrejoinProps) {
  const participants = useParticipants();
  const joining = participants.length > 0;
  const action = joining ? 'Join huddle' : 'Start huddle';
  const [micOn, setMicOn] = React.useState(!initiallyMuted);
  const [cameraOn, setCameraOn] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const reportDevices = React.useCallback(() => setNotice("Couldn't list your audio devices."), []);
  const devices = useMediaDevices(reportDevices);
  const inputs = audioChoices(devices, 'audioinput');
  const outputs = audioChoices(devices, 'audiooutput');
  const [input, setInput] = React.useState(savedInput);
  const [output, setOutput] = React.useState(savedOutput);
  const inputId = selectedChoice(inputs, input);
  const outputId = selectedChoice(outputs, output);
  const micError = React.useCallback((message: string) => {
    setMicOn(false);
    setNotice(message);
  }, []);
  const cameraError = React.useCallback((message: string) => {
    setCameraOn(false);
    setNotice(message);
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
      height = height ? Math.min(height, element.offsetHeight) : element.offsetHeight;
      const next = popoverPosition(
        rect && { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        { width: element.offsetWidth, height },
        { width: view.innerWidth, height: view.innerHeight },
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
    onStart({ muted: !micOn, cameraOn, audioInputId: inputId, audioOutputId: outputId, layout });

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
        {centered && <div className="sbh-prejoin-title">Huddle in {conversation}</div>}
        <div className="sbh-prejoin-preview">
          {cameraOn ? (
            <CameraPreview onError={cameraError} />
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
        {joining && <WhoIsHere ids={participants} useMember={useMember} />}
        <div className="sbh-prejoin-devices">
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
