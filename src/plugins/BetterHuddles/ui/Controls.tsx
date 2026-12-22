// Mute, camera, screen share, captions, full screen, topic and leave, for the huddle you're in.

import { buttonKeys, type ToolbarButton } from '../meta.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { Icon, type IconName } from './icons.tsx';
import { HuddleTopic } from './HuddleTopic.tsx';
import { InvitePeople } from './InvitePeople.tsx';
import { useThreadUnread } from './ThreadPane.tsx';

type Tone = 'default' | 'active' | 'warning' | 'danger';

interface ControlButtonProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
  tone?: Tone;
  disabled?: boolean;
  /** A count, or `true` for a dot. */
  badge?: number | boolean;
}

function Badge({ value }: { value: number | boolean }) {
  if (!value) return null;
  return (
    <span className="sbh-control-badge" aria-hidden="true">
      {typeof value === 'number' ? (value > 9 ? '9+' : value) : ''}
    </span>
  );
}

/** A round call-control button; `tone="danger"` is the red hang-up button. */
export function ControlButton({
  label,
  icon,
  onClick,
  pressed,
  tone = 'default',
  disabled = false,
  badge = false,
}: ControlButtonProps) {
  return (
    <button
      type="button"
      className={`sbh-control sbh-control--${tone}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} size={22} />
      <Badge value={badge} />
    </button>
  );
}

function MuteButton() {
  const { call } = useHuddleUi();
  const state = useCallState();
  return (
    <ControlButton
      label={state.micHint || (state.muted ? 'Unmute microphone' : 'Mute microphone')}
      icon={state.muted ? 'mic-off' : 'mic'}
      pressed={state.muted && !state.micHint}
      tone={state.muted ? 'default' : 'warning'}
      disabled={state.status !== 'connected' || Boolean(state.micHint)}
      onClick={call.toggleMute}
    />
  );
}

function HandButton({ onControlError }: Pick<ControlsProps, 'onControlError'>) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const raised = state.raisedHands.has(state.localUserId);
  return (
    <ControlButton
      label={raised ? 'Lower hand' : 'Raise hand'}
      icon="hand"
      pressed={raised}
      tone={raised ? 'active' : 'default'}
      disabled={state.status !== 'connected'}
      onClick={() => {
        try {
          call.toggleHand();
        } catch (error) {
          onControlError("Couldn't change your raised hand", error);
        }
      }}
    />
  );
}

function LeaveButton() {
  const { call } = useHuddleUi();
  return <ControlButton label="Leave huddle" icon="phone-off" tone="danger" onClick={() => void call.leave()} />;
}

function ThreadButton({
  onControlError,
  onShowThread,
}: Pick<ControlsProps, 'onControlError'> & { onShowThread?: () => void }) {
  const { toggleThread, useThread } = useHuddleUi();
  const state = useCallState();
  const open = !!useThread()?.open;
  const unread = useThreadUnread();
  const [opening, setOpening] = React.useState(false);
  const toggle = async () => {
    setOpening(true);
    try {
      if (!open) onShowThread?.();
      await toggleThread();
    } catch (error) {
      onControlError("Couldn't open the huddle thread", error);
    } finally {
      setOpening(false);
    }
  };
  const newReplies = unread === 1 ? '1 new reply' : `${unread} new replies`;
  return (
    <ControlButton
      label={open ? 'Hide huddle thread' : unread ? `Show huddle thread (${newReplies})` : 'Show huddle thread'}
      icon="message-square"
      pressed={open}
      tone={open ? 'active' : 'default'}
      badge={unread}
      disabled={opening || state.status !== 'connected' || !state.roomId}
      onClick={() => void toggle()}
    />
  );
}

export function CompactControls({
  onControlError,
  onShowThread,
}: Pick<ControlsProps, 'onControlError'> & { onShowThread: () => void }) {
  return (
    <div className="sbh-controls" role="toolbar" aria-label="Huddle controls">
      <MuteButton />
      <HandButton onControlError={onControlError} />
      <InvitePeople />
      <ThreadButton onControlError={onControlError} onShowThread={onShowThread} />
      <HuddleTopic />
      <LeaveButton />
    </div>
  );
}

interface ControlsProps {
  onControlError: (prefix: string, error: unknown) => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onToggleSettings: () => void;
}

export function Controls({ onControlError, fullscreen, onToggleFullscreen, onToggleSettings }: ControlsProps) {
  const { call, useToolbar } = useHuddleUi();
  const { compactControls, pinned } = useToolbar();
  const primary = compactControls ? pinned : buttonKeys;
  const secondary = buttonKeys.filter((key) => !primary.includes(key));
  const hasMore = secondary.length > 0;
  const threadUnread = useThreadUnread();
  const [more, setMore] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const groupId = React.useId();
  React.useEffect(() => {
    const button = trigger.current;
    if (!hasMore) setMore(false);
    if (!more || !button) return;
    const dismiss = (event: PointerEvent) => {
      if (!button.parentElement?.contains(event.target as Node)) setMore(false);
    };
    button.ownerDocument.addEventListener('pointerdown', dismiss, true);
    return () => button.ownerDocument.removeEventListener('pointerdown', dismiss, true);
  }, [more, hasMore]);
  const state = useCallState();
  const connected = state.status === 'connected';
  const run = (prefix: string, control: () => Promise<void>) => () =>
    control().catch((error) => onControlError(prefix, error));

  const buttons: Record<ToolbarButton, React.ReactNode> = {
    pinMic: <MuteButton />,
    pinCamera: (
      <ControlButton
        label={state.cameraOn ? 'Turn camera off' : 'Turn camera on'}
        icon={state.cameraOn ? 'video' : 'video-off'}
        pressed={state.cameraOn}
        tone={state.cameraOn ? 'active' : 'default'}
        disabled={!connected}
        onClick={run("Couldn't change the camera", call.toggleCamera)}
      />
    ),
    pinShare: (
      <ControlButton
        label={state.screenSharing ? 'Stop sharing your screen' : 'Share your screen'}
        icon={state.screenSharing ? 'screen-share-off' : 'screen-share'}
        pressed={state.screenSharing}
        tone={state.screenSharing ? 'active' : 'default'}
        disabled={!connected}
        onClick={run("Couldn't change screen sharing", call.toggleScreenShare)}
      />
    ),
    pinCaptions: (
      <ControlButton
        label={state.captionsOn ? 'Turn off captions' : 'Turn on captions'}
        icon="captions"
        pressed={state.captionsOn}
        tone={state.captionsOn ? 'active' : 'default'}
        disabled={!connected}
        onClick={run("Couldn't turn on captions", call.toggleCaptions)}
      />
    ),
    pinHand: <HandButton onControlError={onControlError} />,
    pinFullscreen: (
      <ControlButton
        label={fullscreen ? 'Exit full screen' : 'Full screen'}
        icon={fullscreen ? 'minimize' : 'maximize'}
        pressed={fullscreen}
        onClick={onToggleFullscreen}
      />
    ),
    pinSettings: <ControlButton label="Huddle settings" icon="settings" onClick={onToggleSettings} />,
    pinThread: <ThreadButton onControlError={onControlError} />,
    pinTopic: <HuddleTopic />,
    pinInvite: <InvitePeople />,
  };
  const renderButton = (key: ToolbarButton) => <React.Fragment key={key}>{buttons[key]}</React.Fragment>;

  return (
    <div
      className="sbh-controls"
      role="toolbar"
      aria-label="Huddle controls"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && more && !event.defaultPrevented && !(event.target as Element).closest('dialog')) {
          event.stopPropagation();
          setMore(false);
          trigger.current?.focus();
        }
      }}
    >
      {primary.map(renderButton)}
      {hasMore && (
        <button
          type="button"
          className="sbh-control"
          title="More options"
          aria-label="More options"
          ref={trigger}
          aria-expanded={more}
          aria-controls={groupId}
          onClick={() => setMore(!more)}
        >
          <Icon name="ellipsis" size={22} />
          <Badge value={!more && secondary.includes('pinThread') && threadUnread > 0} />
        </button>
      )}
      <div
        id={groupId}
        className={more ? 'sbh-more' : 'sbh-more-closed'}
        role="group"
        aria-label="Additional controls"
        onClick={(event) => {
          if (hasMore && (event.target as Element).closest('button.sbh-control')) {
            setMore(false);
            trigger.current?.focus();
          }
        }}
      >
        {secondary.map(renderButton)}
      </div>
      <LeaveButton />
    </div>
  );
}
