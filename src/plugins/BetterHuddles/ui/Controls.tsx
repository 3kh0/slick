// The call controls under the stage, the sidebar tabs beside them, and the minimized bar's controls.

import { buttonKeys, type ToolbarButton } from '../meta.ts';
import { useAudioDevices } from './AudioSettings.tsx';
import { useCallState, useHuddleUi, type SidebarPage } from './context.ts';
import type { CallDialogs } from './dialogs.ts';
import { Icon, type IconName } from './icons.tsx';
import { Menu, MenuHeading, MenuItem, MenuSeparator, usePopover } from './Menu.tsx';
import { useThreadUnread } from './ThreadPane.tsx';

type Tone = 'default' | 'active' | 'off' | 'danger';
type ControlError = (prefix: string, error: unknown) => void;

interface ControlButtonProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
  tone?: Tone;
  disabled?: boolean;
  /** A count, or `true` for a dot. */
  badge?: number | boolean;
  /** `count` is a neutral tally (people here) rather than something new to look at. */
  badgeKind?: 'alert' | 'count';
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
  pressed,
  tone = 'default',
  disabled = false,
  badge = false,
  badgeKind = 'alert',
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
      <Icon name={icon} size={20} />
      <Badge value={badge} kind={badgeKind} />
    </button>
  );
}

/** Everything a toolbar button needs, so it can render as a button or as a More options item. */
interface ControlSpec {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
  tone?: Tone;
  disabled?: boolean;
}

function useControlSpecs(onControlError: ControlError, dialogs: CallDialogs): Record<ToolbarButton, ControlSpec> {
  const { call } = useHuddleUi();
  const state = useCallState();
  const connected = state.status === 'connected';
  const inRoom = connected && !!state.roomId;
  const run = (prefix: string, control: () => Promise<void> | void) => () => {
    try {
      void Promise.resolve(control()).catch((error) => onControlError(prefix, error));
    } catch (error) {
      onControlError(prefix, error);
    }
  };
  const raised = state.raisedHands.has(state.localUserId);
  return {
    pinMic: {
      label: state.muted ? 'Unmute microphone' : 'Mute microphone',
      icon: state.muted ? 'mic-off' : 'mic',
      pressed: state.muted,
      tone: state.muted ? 'off' : 'default',
      disabled: !connected,
      onClick: call.toggleMute,
    },
    pinCamera: {
      label: state.cameraOn ? 'Turn camera off' : 'Turn camera on',
      icon: state.cameraOn ? 'video' : 'video-off',
      pressed: state.cameraOn,
      tone: state.cameraOn ? 'active' : 'default',
      disabled: !connected,
      onClick: run("Couldn't change the camera", call.toggleCamera),
    },
    pinShare: {
      label: state.screenSharing ? 'Stop sharing your screen' : 'Share your screen',
      icon: state.screenSharing ? 'screen-share-off' : 'screen-share',
      pressed: state.screenSharing,
      tone: state.screenSharing ? 'active' : 'default',
      disabled: !connected,
      onClick: run("Couldn't change screen sharing", call.toggleScreenShare),
    },
    pinCaptions: {
      label: state.captionsOn ? 'Turn off captions' : 'Turn on captions',
      icon: 'captions',
      pressed: state.captionsOn,
      tone: state.captionsOn ? 'active' : 'default',
      disabled: !connected,
      onClick: run("Couldn't turn on captions", call.toggleCaptions),
    },
    pinHand: {
      label: raised ? 'Lower hand' : 'Raise hand',
      icon: 'hand',
      pressed: raised,
      tone: raised ? 'active' : 'default',
      disabled: !connected,
      onClick: run("Couldn't change your raised hand", call.toggleHand),
    },
    pinTopic: { label: 'Huddle topic', icon: 'pencil', disabled: !inRoom, onClick: dialogs.topic },
    pinInvite: { label: 'Add people', icon: 'user-plus', disabled: !inRoom, onClick: dialogs.invite },
    pinSettings: { label: 'Huddle settings', icon: 'settings', onClick: () => dialogs.settings() },
  };
}

interface SplitControlProps {
  menuLabel: string;
  tone: Tone;
  disabled?: boolean;
  menu: (close: () => void) => React.ReactNode;
  children: React.ReactNode;
}

/** A control with a chevron beside it that opens a menu of its options. */
function SplitControl({ menuLabel, tone, disabled, menu, children }: SplitControlProps) {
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
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chevron-up" size={16} />
      </button>
      {children}
      {open && (
        <Menu label={menuLabel} onClose={close} align="start">
          {menu(close)}
        </Menu>
      )}
    </div>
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
  const { options, choose } = useAudioDevices(onControlError);
  const deviceItems = (kind: 'audioinput' | 'audiooutput', close: () => void) => {
    const { choices, selected, disabled } = options(kind);
    return choices.map((choice) => (
      <MenuItem
        key={choice.deviceId}
        role="menuitemradio"
        label={choice.label}
        checked={choice.deviceId === selected}
        disabled={disabled}
        onSelect={() => {
          close();
          void choose(kind, choice.deviceId);
        }}
      />
    ));
  };
  return (
    <SplitControl
      menuLabel="Audio options"
      tone={spec.tone ?? 'default'}
      menu={(close) => (
        <>
          <MenuHeading>Microphone</MenuHeading>
          {deviceItems('audioinput', close)}
          <MenuSeparator />
          <MenuHeading>Speaker</MenuHeading>
          {deviceItems('audiooutput', close)}
          <MenuSeparator />
          <MenuItem
            label="Huddle settings"
            icon="settings"
            onSelect={() => {
              close();
              dialogs.settings();
            }}
          />
        </>
      )}
    >
      <ControlButton {...spec} />
    </SplitControl>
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
  const { call } = useHuddleUi();
  const state = useCallState();
  return (
    <SplitControl
      menuLabel="Video options"
      tone={spec.tone ?? 'default'}
      menu={(close) => (
        <>
          <MenuItem
            role="menuitemcheckbox"
            label="Video effect"
            checked={state.shaderOn}
            disabled={state.status !== 'connected'}
            onSelect={() => {
              close();
              call.toggleShader().catch((error) => onControlError("Couldn't switch your video effect", error));
            }}
          />
          <MenuItem
            label="Edit video effect…"
            icon="sparkles"
            onSelect={() => {
              close();
              dialogs.settings('video');
            }}
          />
          <MenuSeparator />
          <MenuItem
            label="Huddle settings"
            icon="settings"
            onSelect={() => {
              close();
              dialogs.settings();
            }}
          />
        </>
      )}
    >
      <ControlButton {...spec} />
    </SplitControl>
  );
}

function LeaveButton() {
  const { call } = useHuddleUi();
  return <ControlButton label="Leave huddle" icon="phone-off" tone="danger" onClick={() => void call.leave()} />;
}

function MoreMenu({ specs, keys }: { specs: Record<ToolbarButton, ControlSpec>; keys: ToolbarButton[] }) {
  const { open, setOpen, ref } = usePopover();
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
        className="sbh-control sbh-control--default"
        title="More options"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="ellipsis" size={20} />
      </button>
      {open && (
        <Menu label="More options" onClose={close}>
          {keys.map((key) => {
            const spec = specs[key];
            return (
              <MenuItem
                key={key}
                label={spec.label}
                icon={spec.icon}
                disabled={spec.disabled}
                onSelect={() => {
                  close();
                  spec.onClick();
                }}
              />
            );
          })}
        </Menu>
      )}
    </div>
  );
}

interface ControlsProps {
  onControlError: ControlError;
  dialogs: CallDialogs;
}

export function Controls({ onControlError, dialogs }: ControlsProps) {
  const { useToolbar } = useHuddleUi();
  const { compactControls, pinned } = useToolbar();
  const specs = useControlSpecs(onControlError, dialogs);
  const primary = compactControls ? pinned : buttonKeys;
  const secondary = buttonKeys.filter((key) => !primary.includes(key));

  const render = (key: ToolbarButton) => {
    if (key === 'pinMic')
      return <MicControl key={key} spec={specs[key]} onControlError={onControlError} dialogs={dialogs} />;
    if (key === 'pinCamera')
      return <CameraControl key={key} spec={specs[key]} onControlError={onControlError} dialogs={dialogs} />;
    return <ControlButton key={key} {...specs[key]} />;
  };

  return (
    <div className="sbh-controls" role="toolbar" aria-label="Huddle controls">
      {primary.map(render)}
      {secondary.length > 0 && <MoreMenu specs={specs} keys={secondary} />}
      <LeaveButton />
    </div>
  );
}

/** Chat and People: which page the sidebar shows. */
export function SidebarTabs({ onControlError }: { onControlError: ControlError }) {
  const { useSidebar, showSidebar } = useHuddleUi();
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
      <ControlButton
        label={page === 'chat' ? 'Hide chat' : unread ? `Show chat (${newReplies})` : 'Show chat'}
        icon="message-square"
        pressed={page === 'chat'}
        tone={page === 'chat' ? 'active' : 'default'}
        badge={unread}
        disabled={opening || !connected || !state.roomId}
        onClick={() => void show('chat')}
      />
      <ControlButton
        label={page === 'people' ? 'Hide people' : 'Show people'}
        icon="users"
        pressed={page === 'people'}
        tone={page === 'people' ? 'active' : 'default'}
        badge={connected ? state.participants.length : false}
        badgeKind="count"
        disabled={!connected}
        onClick={() => void show('people')}
      />
    </div>
  );
}

/** The minimized bar: the essentials, plus Chat, which restores the call to show it. */
export function CompactControls({ onControlError, dialogs, onRestore }: ControlsProps & { onRestore: () => void }) {
  const { showSidebar } = useHuddleUi();
  const specs = useControlSpecs(onControlError, dialogs);
  const state = useCallState();
  const unread = useThreadUnread();
  return (
    <div className="sbh-controls" role="toolbar" aria-label="Huddle controls">
      <ControlButton {...specs.pinMic} />
      <ControlButton {...specs.pinHand} />
      <ControlButton {...specs.pinInvite} />
      <ControlButton
        label="Show chat"
        icon="message-square"
        badge={unread}
        disabled={state.status !== 'connected' || !state.roomId}
        onClick={() => {
          onRestore();
          showSidebar('chat').catch((error) => onControlError("Couldn't open the huddle thread", error));
        }}
      />
      <ControlButton {...specs.pinTopic} />
      <LeaveButton />
    </div>
  );
}
