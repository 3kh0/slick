export const isMac = () => /Mac/.test(globalThis.navigator?.platform ?? '');

type NamedMember = { profile?: { display_name?: string }; real_name?: string } | null | undefined;
export const memberName = (member: NamedMember) => member?.profile?.display_name || member?.real_name || undefined;

export function AccountAvatar({ url, color, size = 28 }: { url?: string; color?: string; size?: number }) {
  return (
    <span className="slick-actas-account">
      <MemberAvatar url={url} size={size} />
      {color && <span className="slick-actas-account__dot" style={{ background: color }} />}
    </span>
  );
}

export function MenuItem({ label, onClick, danger }: { label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`slick-actas-row slick-actas-row--plain${danger ? ' slick-manage-danger' : ''}`}
      onClick={onClick}
    >
      <span className="slick-actas-row__name">{label}</span>
    </button>
  );
}

export function CheckIcon() {
  return (
    <svg className="slick-actas-row__check" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path
        fill="currentColor"
        d="M15.7 5.3a1 1 0 0 1 0 1.4l-7 7a1 1 0 0 1-1.4 0l-3-3a1 1 0 1 1 1.4-1.4L8 11.6l6.3-6.3a1 1 0 0 1 1.4 0"
      />
    </svg>
  );
}

export function MemberAvatar({ url, size = 24 }: { url?: string; size?: number }) {
  return url ? (
    <img className="slick-actas-avatar" src={url} alt="" width={size} height={size} />
  ) : (
    <span className="slick-actas-avatar slick-actas-avatar--empty" style={{ width: size, height: size }} />
  );
}

export function Popover({
  at,
  above = false,
  alignEnd = false,
  onClose,
  label,
  children,
}: {
  at: { x: number; y: number };
  above?: boolean;
  alignEnd?: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    try {
      menu.showPopover?.();
    } catch {}
    const box = menu.getBoundingClientRect();
    const top = above ? at.y - box.height - 6 : at.y;
    menu.style.top = `${Math.max(6, Math.min(top, innerHeight - box.height - 6))}px`;
    const left = alignEnd ? at.x - box.width : at.x;
    menu.style.left = `${Math.max(6, Math.min(left, innerWidth - box.width - 6))}px`;
    const dismiss = (event: MouseEvent) => {
      if (!menu.contains(event.target as Node)) onClose();
    };
    const items = () => Array.from(menu.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)'));
    menu.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (!menu.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      const list = items();
      const index = list.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = index < 0 ? (step > 0 ? 0 : list.length - 1) : (index + step + list.length) % list.length;
      list[next]?.focus();
    };
    document.addEventListener('mousedown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('mousedown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
      try {
        menu.hidePopover?.();
      } catch {}
    };
  }, [at.x, at.y]);
  return (
    <div ref={ref} popover="manual" role="menu" aria-label={label} tabIndex={-1} className="slick-actas-menu">
      {children}
    </div>
  );
}

export const MENU_CSS = `
.slick-actas-menu {
  inset: unset; position: fixed; z-index: 10000; margin: 0;
  width: max-content; min-width: 300px; max-width: min(380px, calc(100vw - 12px)); padding: 8px 0;
  border: 1px solid var(--dt_color-otl-ter, #fff2); border-radius: 8px;
  background: var(--dt_color-base-pry, #1a1d21); color: var(--dt_color-content-pry, inherit);
  box-shadow: 0 0 0 1px #0000000a, 0 8px 24px #0000004d; font-size: 15px; overflow: hidden;
}
.slick-actas-menu:focus { outline: none; }
.slick-actas-heading {
  display: flex; align-items: baseline; padding: 4px 20px 6px;
  font-size: 13px; font-weight: 700; color: var(--dt_color-content-sec, inherit);
}
.slick-actas-heading .slick-actas-kbd { font-weight: 400; }
.slick-actas-separator { height: 1px; margin: 8px 0; background: var(--dt_color-otl-ter, #fff2); }
.slick-actas-row {
  display: flex; align-items: center; gap: 12px; flex: 1 1 auto; min-width: 0; width: 100%; min-height: 28px;
  padding: 6px 20px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.slick-actas-row--plain { padding-top: 4px; padding-bottom: 4px; }
.slick-actas-row:not(:disabled):is(:hover, :focus-visible) {
  background: var(--dt_color-base-inv-hgl-1, #1264a3); color: var(--dt_color-content-inv-pry, #fff); outline: none;
}
.slick-actas-row:not(:disabled):is(:hover, :focus-visible) .slick-actas-row__hint { color: inherit; opacity: .85; }
.slick-actas-row:disabled { cursor: default; }
.slick-actas-row:disabled .slick-actas-account, .slick-actas-row:disabled .slick-actas-row__name { opacity: .5; }
.slick-actas-row__text { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; line-height: 1.3; }
.slick-actas-row__name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; font-weight: 600;
}
.slick-actas-row--plain .slick-actas-row__name { font-weight: 400; }
.slick-actas-row__hint {
  font-size: 13px; color: var(--dt_color-content-sec, inherit); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.slick-actas-row__check { flex: 0 0 auto; margin-left: auto; }
.slick-actas-kbd + .slick-actas-row__check { margin-left: 4px; }
.slick-actas-account { position: relative; flex: 0 0 auto; display: inline-flex; }
.slick-actas-account__dot {
  position: absolute; right: -3px; bottom: -3px; width: 10px; height: 10px; border-radius: 50%;
  box-shadow: 0 0 0 2px var(--dt_color-base-pry, #1a1d21);
}
.slick-actas-kbd {
  margin-left: auto; font: inherit; font-size: 12px; color: var(--dt_color-content-sec, inherit);
}
.slick-actas-row:is(:hover, :focus-visible) .slick-actas-kbd { color: inherit; }
.slick-actas-avatar { border-radius: 6px; flex: 0 0 auto; object-fit: cover; }
.slick-actas-avatar--empty { display: inline-block; background: var(--dt_color-surf-sec, #fff2); }
`;
