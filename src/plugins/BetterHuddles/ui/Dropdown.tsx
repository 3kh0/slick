// A picker that shows its current choice and opens a floating list under itself
// (or above, without room below). The list is `position: fixed`, so a scrolling
// menu around it can't clip it or grow a scrollbar.

import { Icon, type IconName } from './icons.tsx';

export interface DropdownOption {
  value: string;
  label: string;
  /** A small note after the label, such as "camera". */
  tag?: string;
}

interface DropdownProps {
  label: string;
  icon?: IconName;
  options: DropdownOption[];
  selected: string;
  /** Shown when `selected` isn't among the options. */
  placeholder?: string;
  disabled?: boolean;
  onChoose: (value: string) => void;
  /** Reachable with Tab, outside a menu. */
  tabbable?: boolean;
  /** Shown before the chevron, such as a level meter. */
  adornment?: React.ReactNode;
  /** A last item that isn't a choice, such as "Edit effects…". */
  action?: { label: string; icon: IconName; onSelect: () => void };
}

const GAP = 4;
const EDGE = 8;
const MAX_HEIGHT = 260;

interface Placement {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function placeUnder(trigger: HTMLElement): Placement {
  const rect = trigger.getBoundingClientRect();
  const viewHeight = trigger.ownerDocument.defaultView?.innerHeight ?? 0;
  const below = viewHeight - rect.bottom - GAP - EDGE;
  const above = rect.top - GAP - EDGE;
  const base = { left: rect.left, width: rect.width };
  if (below >= Math.min(MAX_HEIGHT, 160) || below >= above)
    return { ...base, top: rect.bottom + GAP, maxHeight: Math.min(MAX_HEIGHT, below) };
  return { ...base, bottom: viewHeight - rect.top + GAP, maxHeight: Math.min(MAX_HEIGHT, above) };
}

export function Dropdown({
  label,
  icon,
  options,
  selected,
  placeholder = 'System default',
  disabled = false,
  onChoose,
  tabbable,
  adornment,
  action,
}: DropdownProps) {
  const [placement, setPlacement] = React.useState<Placement | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const open = placement !== null && !disabled;
  const current = options.find((option) => option.value === selected)?.label ?? placeholder;

  const close = (refocus: boolean) => {
    setPlacement(null);
    if (refocus) trigger.current?.focus();
  };

  React.useLayoutEffect(() => {
    const element = list.current;
    if (!open || !element || !placement) return;
    // A transformed ancestor (the centered pre-join popover) moves where `fixed` starts; correct for it.
    const rect = element.getBoundingClientRect();
    const viewHeight = element.ownerDocument.defaultView?.innerHeight ?? 0;
    element.style.left = `${2 * placement.left - rect.left}px`;
    if (placement.top !== undefined) element.style.top = `${2 * placement.top - rect.top}px`;
    if (placement.bottom !== undefined) element.style.bottom = `${2 * placement.bottom - (viewHeight - rect.bottom)}px`;
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus({ preventScroll: false });
  }, [open, placement]);

  React.useEffect(() => {
    const doc = trigger.current?.ownerDocument;
    const view = doc?.defaultView;
    if (!open || !doc || !view) return;
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !trigger.current?.contains(target)) close(false);
    };
    // The list stays where it opened; anything that moves the trigger closes it instead.
    const reposition = () => close(false);
    doc.addEventListener('pointerdown', dismiss, true);
    view.addEventListener('resize', reposition);
    return () => {
      doc.removeEventListener('pointerdown', dismiss, true);
      view.removeEventListener('resize', reposition);
    };
  }, [open]);

  const onListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    const index = items.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
    const go = (next: number) => items[(next + items.length) % items.length]?.focus();
    const keys: Record<string, () => void> = {
      ArrowDown: () => go(index + 1),
      ArrowUp: () => go(index - 1),
      Home: () => go(0),
      End: () => go(items.length - 1),
      Escape: () => close(true),
      Tab: () => close(true),
    };
    const handle = keys[event.key];
    // Arrow keys and Escape belong to the list, not to the menu or popover around it.
    event.stopPropagation();
    if (!handle) return;
    event.preventDefault();
    handle();
  };

  const pick = (value: string) => {
    close(true);
    if (value !== selected) onChoose(value);
  };

  return (
    <div className="sbh-picker">
      <button
        ref={trigger}
        type="button"
        role="menuitem"
        className="sbh-picker-button"
        tabIndex={tabbable ? 0 : -1}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`${label}: ${current}`}
        disabled={disabled}
        onClick={() => (open ? close(false) : trigger.current && setPlacement(placeUnder(trigger.current)))}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' || open || !trigger.current) return;
          event.preventDefault();
          event.stopPropagation();
          setPlacement(placeUnder(trigger.current));
        }}
      >
        {icon && <Icon name={icon} size={16} />}
        <span className="sbh-menu-label">{current}</span>
        {adornment}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
      </button>
      {open && placement && (
        <div
          ref={list}
          className="sbh-dropdown"
          role="menu"
          aria-label={label}
          style={{
            left: placement.left,
            width: placement.width,
            top: placement.top,
            bottom: placement.bottom,
            maxHeight: placement.maxHeight,
          }}
          onKeyDown={onListKeyDown}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="menuitemradio"
              aria-checked={option.value === selected}
              className="sbh-menu-item"
              tabIndex={-1}
              onClick={() => pick(option.value)}
            >
              <span className="sbh-menu-icon">{option.value === selected && <Icon name="check" size={16} />}</span>
              <span className="sbh-menu-label">{option.label}</span>
              {option.tag && <span className="sbh-tag">{option.tag}</span>}
            </button>
          ))}
          {action && (
            <button
              type="button"
              role="menuitem"
              className="sbh-menu-item sbh-dropdown-action"
              tabIndex={-1}
              onClick={() => {
                close(false);
                action.onSelect();
              }}
            >
              <span className="sbh-menu-icon">
                <Icon name={action.icon} size={16} />
              </span>
              <span className="sbh-menu-label">{action.label}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
