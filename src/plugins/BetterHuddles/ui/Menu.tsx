import { Icon, type IconName } from './icons.tsx';

const ITEM_SELECTOR = '[role^="menuitem"]:not(:disabled)';

/** Open state for a menu anchored in `ref`; a press anywhere outside it closes the menu. */
export function usePopover() {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const anchor = ref.current;
    if (!open || !anchor) return;
    const dismiss = (event: PointerEvent) => {
      if (!anchor.contains(event.target as Node)) setOpen(false);
    };
    anchor.ownerDocument.addEventListener('pointerdown', dismiss, true);
    return () => anchor.ownerDocument.removeEventListener('pointerdown', dismiss, true);
  }, [open]);
  return { open, setOpen, ref };
}

interface MenuProps {
  label: string;
  onClose: () => void;
  align?: 'start' | 'center' | 'end';
  className?: string;
  children: React.ReactNode;
}

/** A menu that opens above its trigger, with arrow-key navigation. */
export function Menu({ label, onClose, align = 'center', className, children }: MenuProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    ref.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus();
  }, []);
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
    const index = items.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
    items[(index + step + items.length) % items.length]?.focus();
  };
  return (
    <div
      ref={ref}
      className={`sbh-menu sbh-menu--${align}${className ? ` ${className}` : ''}`}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

interface MenuItemProps {
  label: string;
  icon?: IconName;
  onSelect: () => void;
  checked?: boolean;
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
  disabled?: boolean;
}

export function MenuItem({ label, icon, onSelect, checked, role = 'menuitem', disabled }: MenuItemProps) {
  return (
    <button
      type="button"
      className="sbh-menu-item"
      role={role}
      aria-checked={role === 'menuitem' ? undefined : !!checked}
      disabled={disabled}
      tabIndex={-1}
      onClick={onSelect}
    >
      <span className="sbh-menu-icon">
        {role !== 'menuitem' ? checked && <Icon name="check" size={16} /> : icon && <Icon name={icon} size={16} />}
      </span>
      <span className="sbh-menu-label">{label}</span>
    </button>
  );
}

export function MenuHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="sbh-menu-heading" role="presentation">
      {children}
    </div>
  );
}

export function MenuSeparator() {
  return <div className="sbh-menu-separator" role="separator" />;
}
