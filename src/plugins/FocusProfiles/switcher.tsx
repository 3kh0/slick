import type { ElementsAPI, PopoverProps } from '../../app/api/elements.ts';
import type { Store } from '../../app/store.ts';
import type { FocusState } from './rules.ts';
import { describeRules, summarize } from './summary.ts';

export type SwitcherContext = {
  store: Store<FocusState>;
  open: Store<boolean>;
  /** What the menu opens from; the top-bar button when unset. */
  anchor: Store<HTMLElement | null>;
  setActive(id: string | null): void;
  openEditor(): void;
  choosing(): boolean;
  pickerOpened(): void;
  showButton(): boolean;
  elements: ElementsAPI;
};

function emojiElement(text: string) {
  const [, name = 'dart', tone] = /^:([^:]+):(?::skin-tone-(\d):)?$/.exec(text) ?? [];
  return { type: 'emoji' as const, name, ...(tone ? { skin_tone: Number(tone) } : {}) };
}

/** A profile's emoji, without Slack's hover card; `xlarge` for anything over 22px. */
export function Emoji({
  elements,
  name,
  size = 'medium',
}: {
  elements: ElementsAPI;
  name: string;
  size?: 'medium' | 'xlarge';
}) {
  return (
    <span className="slick-focus-emoji" aria-hidden="true">
      <elements.Emoji element={emojiElement(name)} emojiSize={size} isEmojiTooltipHidden />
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

type Placement = { targetBounds: PopoverProps['targetBounds']; position: string; offsetX: number; offsetY: number };

function placeMenu(anchor: HTMLElement | null | undefined): Placement {
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : undefined;
  if (!rect?.width) {
    const x = window.innerWidth / 2;
    return { targetBounds: { top: 40, bottom: 40, left: x, right: x }, position: 'bottom', offsetX: 0, offsetY: 0 };
  }
  const targetBounds = { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
  // Slack's focus button sits at the bottom of the rail, like its Create button.
  if (rect.top > window.innerHeight / 2) return { targetBounds, position: 'right-bottom', offsetX: 15, offsetY: 0 };
  return { targetBounds, position: 'bottom-right', offsetX: 0, offsetY: 6 };
}

export function Switcher() {
  const current = React.useSyncExternalStore(subscribe, () => host);
  return current ? <SwitcherView key={current.key} ctx={current.ctx} /> : null;
}

function SwitcherView({ ctx }: { ctx: SwitcherContext }) {
  const state = ctx.store.use();
  const open = ctx.open.use();
  const button = React.useRef<HTMLButtonElement>(null);
  const [placement, setPlacement] = React.useState<Placement | null>(null);
  const active = state.profiles.find((profile) => profile.id === state.active);
  const showButton = ctx.showButton();
  const choosing = ctx.choosing();

  React.useLayoutEffect(() => {
    if (!open) return setPlacement(null);
    setPlacement(
      placeMenu(ctx.anchor.get() ?? button.current ?? document.querySelector<HTMLElement>('.slick-focus-trigger')),
    );
  }, [open]);

  const close = () => {
    ctx.open.set(false);
    ctx.anchor.set(null);
  };

  React.useEffect(() => {
    if (!open && !choosing) return;
    const controller = new AbortController();
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const digit = choosing && event.key === 'Escape' ? '0' : /^Digit([0-9])$/.exec(event.code)?.[1];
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
    return () => controller.abort();
  }, [open, choosing, state.profiles]);

  const pick = (id: string | null) => {
    ctx.setActive(id);
    close();
  };

  if (choosing) return <StartupPicker ctx={ctx} state={state} pick={pick} />;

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
      {open && placement && <SwitcherMenu ctx={ctx} placement={placement} state={state} pick={pick} close={close} />}
    </>
  );
}

function StartupPicker({
  ctx,
  state,
  pick,
}: {
  ctx: SwitcherContext;
  state: FocusState;
  pick(id: string | null): void;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const title = React.useId();
  React.useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    ctx.pickerOpened();
    return () => node.close();
  }, [ctx]);
  return (
    <dialog
      ref={dialog}
      className="slick-focus-start"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        pick(null);
      }}
    >
      <div className="slick-focus-start__content">
        <h1 id={title}>Choose a focus profile</h1>
        <div className="slick-focus-start__profiles">
          {state.profiles.map((profile, index) => (
            <button
              type="button"
              className="slick-focus-start__profile"
              key={profile.id}
              onClick={() => pick(profile.id)}
            >
              <Emoji elements={ctx.elements} name={profile.emoji} size="xlarge" />
              <span>
                <strong>{profile.name}</strong>
                <span>{summarize(profile)}</span>
              </span>
              {index < 9 && <kbd aria-hidden="true">{index + 1}</kbd>}
            </button>
          ))}
        </div>
        <button type="button" className="slick-focus-start__skip" onClick={() => pick(null)}>
          Continue without a profile <kbd aria-hidden="true">0</kbd>
        </button>
      </div>
    </dialog>
  );
}

type MenuRow = {
  id: string | null;
  key: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  shortcut?: string;
};

function SwitcherMenu({
  ctx,
  placement,
  state,
  pick,
  close,
}: {
  ctx: SwitcherContext;
  placement: Placement;
  state: FocusState;
  pick(id: string | null): void;
  close(): void;
}) {
  const { Popover, Menu, MenuItem, MenuItemHeader, MenuSeparator, SvgIcon } = ctx.elements;
  const id = `slick-focus-menu-${React.useId()}`;
  const rows: MenuRow[] = [
    ...state.profiles.map((profile, index) => ({
      id: profile.id,
      key: profile.id,
      icon: <Emoji elements={ctx.elements} name={profile.emoji} />,
      title: profile.name,
      subtitle: describeRules(profile),
      shortcut: index < 9 ? String(index + 1) : undefined,
    })),
    { id: null, key: 'off', icon: <TargetIcon size={20} />, title: 'Off', subtitle: 'Show everything', shortcut: '0' },
  ];
  return (
    <Popover isOpen {...placement} onClose={close} useRestoreFocus shouldFade={false} ariaHideApp={false}>
      <div className="p-ia4_create_menu__container">
        <Menu
          isOpen
          onClose={close}
          onTriggerClose={close}
          onMenuItemSelected={close}
          menuClassNames="p-ia4_create_menu p-peek_card--animate-in slick-focus-menu"
          width={360}
          noMargin
          styleMode="alternate"
          aria-labelledby={`${id}-label`}
        >
          <MenuItemHeader for={id} label="Focus profile" className="p-ia4_create_menu__header p-peek_card__header" />
          {rows.map((row) => {
            const checked = row.id === state.active;
            return (
              <MenuItem
                key={row.key}
                type="radio"
                checked={checked}
                onSelected={() => pick(row.id)}
                className="p-ia4_create_menu__item"
                ariaLabelledBy={`${id}-${row.key}-label`}
                ariaDescribedBy={`${id}-${row.key}-description`}
              >
                <div
                  className={`p-ia4_create_menu__item__icon slick-focus-menu__icon ${checked ? 'slick-focus-menu__icon--on' : 'p-ia4_create_menu__item__icon--channel'}`}
                >
                  {row.icon}
                </div>
                <div className="p-ia4_create_menu__item__label">
                  <div id={`${id}-${row.key}-label`} className="p-ia4_create_menu__item__label__title">
                    {row.title}
                  </div>
                  <div id={`${id}-${row.key}-description`} className="p-ia4_create_menu__item__label__subtitle">
                    {row.subtitle}
                  </div>
                </div>
                <div className="p-ia4_create_menu__item__shortcut slick-focus-menu__shortcut">
                  {checked && <SvgIcon name="check" size={16} />}
                  {row.shortcut}
                </div>
              </MenuItem>
            );
          })}
          <MenuSeparator noPadding />
          <MenuItem
            onSelected={() => ctx.openEditor()}
            className="p-ia4_create_menu__item"
            ariaLabelledBy={`${id}-manage`}
          >
            <div className="p-ia4_create_menu__item__icon p-ia4_create_menu__item__icon--invite">
              <SvgIcon name="settings" size={20} />
            </div>
            <div className="p-ia4_create_menu__item__label">
              <div id={`${id}-manage`} className="p-ia4_create_menu__item__label__title">
                {state.profiles.length ? 'Manage profiles…' : 'Create a profile…'}
              </div>
            </div>
          </MenuItem>
        </Menu>
      </div>
    </Popover>
  );
}
