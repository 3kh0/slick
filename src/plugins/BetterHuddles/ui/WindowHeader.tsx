import type { CallState } from '../huddleCall.ts';
import type { StageEntry } from '../media/stageLayout.ts';
import { memberDisplayName } from './callText.ts';
import { useHuddleUi } from './context.ts';
import { ElapsedTime } from './ElapsedTime.tsx';
import { focusChoices } from './featured.ts';
import { Avatar } from './HuddleCard.tsx';
import { Icon, type IconName } from './icons.tsx';
import { Menu, usePopover } from './Menu.tsx';
import { SignalIndicator } from './SignalIndicator.tsx';
import type { useStageView } from './Stage.tsx';
import { useControlTip } from './useControlTip.ts';
import { useElementSize } from './useElementSize.ts';

type StageView = ReturnType<typeof useStageView>;

interface HeaderButtonProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
}

function HeaderButton({ label, icon, onClick, pressed }: HeaderButtonProps) {
  return (
    <button
      type="button"
      className="sbh-header-button"
      onClick={onClick}
      aria-label={label}
      {...useControlTip(label)}
      aria-pressed={pressed}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

function WindowButtons({ fullscreen, onToggleFullscreen }: { fullscreen: boolean; onToggleFullscreen: () => void }) {
  const { surface, moveCall } = useHuddleUi();
  if (fullscreen) return <HeaderButton label="Exit full screen" icon="minimize" onClick={onToggleFullscreen} />;
  return (
    <>
      <HeaderButton label="Picture in picture" icon="picture-in-picture-2" onClick={() => moveCall('pip')} />
      {surface === 'popout' ? (
        <HeaderButton label="Move into Slack" icon="minimize-2" onClick={() => moveCall('slack')} />
      ) : (
        <HeaderButton label="Pop out" icon="square-arrow-out-up-right" onClick={() => moveCall('popout')} />
      )}
      <HeaderButton label="Full screen" icon="maximize" onClick={onToggleFullscreen} />
    </>
  );
}

function FocusButton({ entry, view, close }: { entry: StageEntry; view: StageView; close?: () => void }) {
  const name = memberDisplayName(useHuddleUi().useMember(entry.userId ?? ''));
  const label = entry.pinned ? 'Focus on ' + name : 'Show screen shared by ' + name;
  const pressed = view.chosen === entry.key;
  const tip = useControlTip(pressed ? 'Return to the participant strip' : label);
  const select = () => {
    close?.();
    view.select(pressed ? 'shares' : entry.key);
  };
  const avatar = (
    <span className="sbh-focus-avatar">
      <Avatar userId={entry.userId} size={22} speaking={false} />
      <span className="sbh-focus-badge">
        <Icon name={entry.pinned ? 'pin' : 'monitor-up'} size={11} />
      </span>
    </span>
  );
  if (close) {
    return (
      <button
        type="button"
        className="sbh-menu-item"
        role="menuitemcheckbox"
        tabIndex={-1}
        aria-checked={pressed}
        aria-label={label}
        onClick={select}
      >
        {avatar}
        <span className="sbh-menu-label">{name}</span>
        <span className="sbh-menu-detail">{entry.pinned ? 'Pin' : 'Screen'}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className="sbh-header-button sbh-focus-button"
      aria-label={label}
      {...tip}
      aria-pressed={pressed}
      onClick={select}
    >
      {avatar}
    </button>
  );
}

function MoreChoices({ entries, view }: { entries: StageEntry[]; view: StageView }) {
  const { open, setOpen, ref } = usePopover();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const label = 'More pins and shared screens';
  return (
    <div
      ref={ref}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="sbh-header-button sbh-focus-more"
        ref={trigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-selected={entries.some((entry) => entry.key === view.chosen) || undefined}
        {...useControlTip(label)}
        onClick={() => setOpen(!open)}
      >
        +{entries.length}
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <Menu label={label} onClose={close} className="sbh-focus-menu">
          {entries.map((entry) => (
            <FocusButton key={entry.key} entry={entry} view={view} close={close} />
          ))}
        </Menu>
      )}
    </div>
  );
}

const FOCUS_SLOT = 40;

function StageSwitcher({ view }: { view: StageView }) {
  const { featured, select, chosen } = view;
  const list = React.useRef<HTMLDivElement>(null);
  const { width } = useElementSize(list);
  const choices = featured.length === 1 && !featured[0].pinned ? [] : featured;
  const { visible, more } = focusChoices(choices, chosen, Math.max(1, Math.round(width / FOCUS_SLOT)));
  const subject = featured.every((entry) => entry.pinned)
    ? 'pinned people'
    : featured.some((entry) => entry.pinned)
      ? 'pins and screens'
      : 'screens';
  return (
    <div className="sbh-share-switch" role="group" aria-label="Huddle layout">
      <HeaderButton
        label="Show everyone in a grid"
        icon="grid-2x2"
        pressed={chosen === 'grid'}
        onClick={() => select('grid')}
      />
      <HeaderButton
        label={`Show ${subject} with a participant strip`}
        icon="participant-strip"
        pressed={chosen === 'shares'}
        onClick={() => select('shares')}
      />

      <div
        ref={list}
        className="sbh-focus-list"
        style={{ width: choices.length * FOCUS_SLOT, display: choices.length ? undefined : 'none' }}
      >
        {visible.map((entry) => (
          <FocusButton key={entry.key} entry={entry} view={view} />
        ))}
        {!!more.length && <MoreChoices entries={more} view={view} />}
      </div>
    </div>
  );
}

function CallStatus({ state }: { state: CallState }) {
  if (state.status === 'failed') return 'Not connected';
  if (state.status !== 'connected') return state.rejoining ? 'Rejoining…' : 'Connecting…';
  if (state.reconnecting) return 'Reconnecting…';
  return <ElapsedTime connectedAt={state.connectedAt} />;
}

interface WindowHeaderProps {
  headerRef: React.RefObject<HTMLElement | null>;
  view: StageView;
  editTopic: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}

export function WindowHeader({ headerRef, view, editTopic, fullscreen, onToggleFullscreen }: WindowHeaderProps) {
  const { conversationLabel, openChannel, useTopic } = useHuddleUi();
  const { state } = view;
  const channel = conversationLabel(state.channelId);
  const topic = useTopic();
  return (
    <header ref={headerRef} className="sbh-header">
      <div className="sbh-where">
        <button type="button" className="sbh-where-name" title={channel} onClick={() => void openChannel()}>
          {channel}
        </button>
        {topic && (
          <button type="button" className="sbh-where-name sbh-topic-name" title={topic} onClick={editTopic}>
            {topic}
          </button>
        )}
        <span className="sbh-meta">
          <CallStatus state={state} />
        </span>
        {state.status === 'connected' && <SignalIndicator />}
      </div>
      {!!view.featured.length && <StageSwitcher view={view} />}
      {state.status !== 'failed' && (
        <div className="sbh-header-end">
          <WindowButtons fullscreen={fullscreen} onToggleFullscreen={onToggleFullscreen} />
        </div>
      )}
    </header>
  );
}
