import type { ElementsAPI } from '../../app/api/elements.ts';
import type { Store } from '../../app/store.ts';
import type { FocusState } from './rules.ts';

export type SwitcherContext = {
  store: Store<FocusState>;
  open: Store<boolean>;
  /** What the menu opens from; the top-bar button when unset. */
  anchor: Store<HTMLElement | null>;
  setActive(id: string | null): void;
  openEditor(): void;
  showButton(): boolean;
  elements: ElementsAPI;
};

export function Emoji({ elements, name }: { elements: ElementsAPI; name: string }) {
  return (
    <span className="slick-focus-emoji" aria-hidden="true">
      <elements.MrkdwnElement text={name} />
    </span>
  );
}

export function TargetIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7.5" />
      <circle cx="10" cy="10" r="4" />
      <circle cx="10" cy="10" r="0.8" fill="currentColor" />
    </svg>
  );
}

// A patched HelpButton keeps rendering until Slack re-renders it, so the switcher
// follows whichever plugin instance is running instead of the one that patched it.
let host: { ctx: SwitcherContext; key: number } | null = null;
let hosts = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function setSwitcherHost(ctx: SwitcherContext | null): void {
  host = ctx ? { ctx, key: ++hosts } : null;
  for (const listener of listeners) listener();
}

/** Stands in for Slack's focus mode button. */
export function FocusTrigger() {
  const current = React.useSyncExternalStore(subscribe, () => host);
  return current ? <FocusTriggerView key={current.key} ctx={current.ctx} /> : null;
}

function FocusTriggerView({ ctx }: { ctx: SwitcherContext }) {
  const state = ctx.store.use();
  const open = ctx.open.use();
  const active = state.profiles.find((profile) => profile.id === state.active);
  const label = active ? `Focus: ${active.name}` : 'Focus profiles';
  return (
    <ctx.elements.Tooltip tip={open ? null : label} position="right">
      <button
        type="button"
        className={`c-button-unstyled p-control_strip__circle_button slick-focus-trigger${active ? ' p-control_strip__circle_button--active' : ''}`}
        aria-label={active ? `Focus profile: ${active.name}` : 'Focus profiles'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          ctx.anchor.set(event.currentTarget);
          ctx.open.set(!open);
        }}
      >
        {active ? <Emoji elements={ctx.elements} name={active.emoji} /> : <TargetIcon size={20} />}
      </button>
    </ctx.elements.Tooltip>
  );
}

type Position = { top?: number; bottom?: number; left?: number; right?: number };

function placeMenu(anchor: HTMLElement | null | undefined): Position {
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : undefined;
  if (!rect?.width) return { top: 48, right: Math.max(8, window.innerWidth / 2 - 140) };
  // Slack's focus button sits at the bottom of the rail, so open upwards from it.
  if (rect.top > window.innerHeight / 2) return { bottom: window.innerHeight - rect.top + 6, left: rect.left };
  return { top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) };
}

export function Switcher() {
  const current = React.useSyncExternalStore(subscribe, () => host);
  return current ? <SwitcherView key={current.key} ctx={current.ctx} /> : null;
}

function SwitcherView({ ctx }: { ctx: SwitcherContext }) {
  const state = ctx.store.use();
  const open = ctx.open.use();
  const button = React.useRef<HTMLButtonElement>(null);
  const menu = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<Position | null>(null);
  const active = state.profiles.find((profile) => profile.id === state.active);
  const showButton = ctx.showButton();

  React.useLayoutEffect(() => {
    if (!open) return;
    setPosition(
      placeMenu(ctx.anchor.get() ?? button.current ?? document.querySelector<HTMLElement>('.slick-focus-trigger')),
    );
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const close = () => {
      ctx.open.set(false);
      ctx.anchor.set(null);
    };
    window.addEventListener(
      'mousedown',
      (event) => {
        const target = event.target as Node;
        const anchor = ctx.anchor.get() ?? button.current;
        if (!menu.current?.contains(target) && !anchor?.contains(target)) close();
      },
      { capture: true, signal: controller.signal },
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
          return;
        }
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
        if (!digit) return;
        const index = Number(digit);
        const profile = index ? state.profiles[index - 1] : undefined;
        if (index && !profile) return;
        event.preventDefault();
        event.stopPropagation();
        ctx.setActive(profile?.id ?? null);
        close();
      },
      { capture: true, signal: controller.signal },
    );
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"], [role="menuitemradio"]')?.focus();
    return () => controller.abort();
  }, [open, state.profiles]);

  const pick = (id: string | null) => {
    ctx.setActive(id);
    ctx.open.set(false);
    ctx.anchor.set(null);
  };

  return (
    <>
      {showButton && (
        <div className="p-top_nav__windows_controls_container">
          <button
            ref={button}
            type="button"
            className={`c-button-unstyled p-top_nav__button slick-focus-button${active ? ' slick-focus-button--on' : ''}`}
            aria-label={active ? `Focus profile: ${active.name}` : 'Focus profiles'}
            title={active ? `Focus: ${active.name}` : 'Focus profiles'}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={(event) => {
              ctx.anchor.set(event.currentTarget);
              ctx.open.set(!open);
            }}
          >
            {active ? <Emoji elements={ctx.elements} name={active.emoji} /> : <TargetIcon />}
          </button>
        </div>
      )}
      {open && position && (
        <div ref={menu} role="menu" aria-label="Focus profiles" className="slick-focus-menu" style={position}>
          <div className="slick-focus-menu__header">Focus profile</div>
          {state.profiles.map((profile, index) => (
            <button
              key={profile.id}
              type="button"
              role="menuitemradio"
              aria-checked={profile.id === state.active}
              className="slick-focus-menu__item"
              onClick={() => pick(profile.id)}
            >
              <Emoji elements={ctx.elements} name={profile.emoji} />
              <span className="slick-focus-menu__label">{profile.name}</span>
              {index < 9 && <kbd>{index + 1}</kbd>}
              <span className="slick-focus-menu__check" aria-hidden="true">
                {profile.id === state.active && <ctx.elements.SvgIcon name="check" size={16} />}
              </span>
            </button>
          ))}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!active}
            className="slick-focus-menu__item"
            onClick={() => pick(null)}
          >
            <span className="slick-focus-emoji" aria-hidden="true">
              <TargetIcon />
            </span>
            <span className="slick-focus-menu__label">Off</span>
            <kbd>0</kbd>
            <span className="slick-focus-menu__check" aria-hidden="true">
              {!active && <ctx.elements.SvgIcon name="check" size={16} />}
            </span>
          </button>
          <div className="slick-focus-menu__separator" role="separator" />
          <button type="button" role="menuitem" className="slick-focus-menu__item" onClick={() => ctx.openEditor()}>
            <span className="slick-focus-menu__label">
              {state.profiles.length ? 'Manage profiles…' : 'Create a profile…'}
            </span>
            <span className="slick-focus-menu__check" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
