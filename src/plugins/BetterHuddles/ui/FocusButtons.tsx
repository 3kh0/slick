import type { StageEntry } from '../media/stageLayout.ts';
import { memberDisplayName } from './callText.ts';
import { useHuddleUi } from './context.ts';
import { Avatar } from './HuddleCard.tsx';
import { Icon, type IconName } from './icons.tsx';
import { Menu, usePopover } from './Menu.tsx';
import { useControlTip } from './useControlTip.ts';

export const FOCUS_SLOT = 40;

interface HeaderButtonProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
  menuOpen?: boolean;
}

export function HeaderButton({ label, icon, onClick, pressed, menuOpen }: HeaderButtonProps) {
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

/** Picks what the stage shows; the layout menu opens from the button that's already on. */
export interface FocusView {
  chosen: string;
  select: (key: string) => void;
}

interface StripMenu {
  open: boolean;
  toggle: () => void;
}

export function FocusButton({
  entry,
  view,
  close,
  menu,
}: {
  entry: StageEntry;
  view: FocusView;
  close?: () => void;
  menu?: StripMenu;
}) {
  const name = memberDisplayName(useHuddleUi().useMember(entry.userId ?? ''));
  const label = entry.pinned ? 'Focus on ' + name : 'Show screen shared by ' + name;
  const pressed = view.chosen === entry.key;
  const tip = useControlTip(pressed && menu ? 'Participant strip position' : label);
  const select = () => {
    close?.();
    if (!pressed) view.select(entry.key);
    else menu?.toggle();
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
        aria-haspopup={pressed && menu ? 'menu' : undefined}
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
      aria-haspopup={pressed && menu ? 'menu' : undefined}
      aria-expanded={pressed ? menu?.open : undefined}
      aria-pressed={pressed}
      onClick={select}
    >
      {avatar}
    </button>
  );
}

export function MoreChoices({ entries, view, menu }: { entries: StageEntry[]; view: FocusView; menu?: StripMenu }) {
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
          if (menu?.open) menu.toggle();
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
