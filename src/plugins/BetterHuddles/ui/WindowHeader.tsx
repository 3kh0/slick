import { settings } from '../meta.ts';
import type { CallState } from '../huddleCall.ts';
import type { StageEntry } from '../media/stageLayout.ts';
import { memberDisplayName } from './callText.ts';
import { useHuddleUi } from './context.ts';
import { ElapsedTime } from './ElapsedTime.tsx';
import { focusChoices } from './featured.ts';
import { Avatar } from './HuddleCard.tsx';
import { Icon, type IconName } from './icons.tsx';
import { Menu, MenuHeading, MenuItem, usePopover } from './Menu.tsx';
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
  menuOpen?: boolean;
}

function HeaderButton({ label, icon, onClick, pressed, menuOpen }: HeaderButtonProps) {
  return (
    <button
      type="button"
      className="sbh-header-button"
      onClick={onClick}
      aria-label={label}
      {...useControlTip(label)}
      aria-pressed={pressed}
      aria-haspopup={menuOpen === undefined ? undefined : 'menu'}
      aria-expanded={menuOpen}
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

interface StripMenu {
  open: boolean;
  toggle: () => void;
}

function FocusButton({
  entry,
  view,
  close,
  menu,
}: {
  entry: StageEntry;
  view: StageView;
  close?: () => void;
  menu: StripMenu;
}) {
  const name = memberDisplayName(useHuddleUi().useMember(entry.userId ?? ''));
  const label = entry.pinned ? 'Focus on ' + name : 'Show screen shared by ' + name;
  const pressed = view.chosen === entry.key;
  const tip = useControlTip(pressed ? 'Participant strip position' : label);
  const select = () => {
    close?.();
    if (pressed) menu.toggle();
    else view.select(entry.key);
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
        aria-haspopup={pressed ? 'menu' : undefined}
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
      aria-haspopup={pressed ? 'menu' : undefined}
      aria-expanded={pressed ? menu.open : undefined}
      aria-pressed={pressed}
      onClick={select}
    >
      {avatar}
    </button>
  );
}

function MoreChoices({ entries, view, menu }: { entries: StageEntry[]; view: StageView; menu: StripMenu }) {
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
        onClick={() => {
          if (menu.open) menu.toggle();
          setOpen(!open);
        }}
      >
        +{entries.length}
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <Menu label={label} onClose={close} className="sbh-focus-menu">
          {entries.map((entry) => (
            <FocusButton key={entry.key} entry={entry} view={view} menu={menu} close={close} />
          ))}
        </Menu>
      )}
    </div>
  );
}

const FOCUS_SLOT = 40;

function StageSwitcher({ view }: { view: StageView }) {
  const { featured, select, chosen } = view;
  const { useSettings, setSetting } = useHuddleUi();
  const { participantSide } = useSettings();
  const { open, setOpen, ref } = usePopover();
  const close = () => {
    setOpen(false);
    ref.current?.querySelector<HTMLElement>('[aria-pressed=true], [data-selected]')?.focus();
  };
  const menu = { open, toggle: () => setOpen(!open) };
  React.useEffect(() => setOpen(false), [chosen]);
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
    <div
      ref={ref}
      className="sbh-share-switch"
      role="group"
      aria-label="Huddle layout"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <HeaderButton
        label="Show everyone in a grid"
        icon="grid-2x2"
        pressed={chosen === 'grid'}
        onClick={() => select('grid')}
      />
      <HeaderButton
        label={chosen === 'shares' ? 'Participant strip position' : `Show ${subject} with a participant strip`}
        menuOpen={chosen === 'shares' ? open : undefined}
        icon="participant-strip"
        pressed={chosen === 'shares'}
        onClick={chosen === 'shares' ? menu.toggle : () => select('shares')}
      />

      <div
        ref={list}
        className="sbh-focus-list"
        style={{ width: choices.length * FOCUS_SLOT, display: choices.length ? undefined : 'none' }}
      >
        {visible.map((entry) => (
          <FocusButton key={entry.key} entry={entry} view={view} menu={menu} />
        ))}
        {!!more.length && <MoreChoices entries={more} view={view} menu={menu} />}
      </div>
      {open && (
        <Menu label="Participant strip position" onClose={close} className="sbh-focus-menu">
          <MenuHeading>Participant strip</MenuHeading>
          {settings.participantSide.options.map(({ value, label }) => (
            <MenuItem
              key={value}
              role="menuitemradio"
              label={label}
              checked={participantSide === value}
              onSelect={() => {
                close();
                view.revealStrip(value !== 'hidden');
                void setSetting('participantSide', value);
              }}
            />
          ))}
        </Menu>
      )}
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
        <span className="sbh-meta" data-time={(state.status === 'connected' && !state.reconnecting) || undefined}>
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
