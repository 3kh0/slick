// Owns its menu markup rather than depend on the unverified props of Slack's
// private MenuFromTemplate.

import { lazyComponent, patchComponent, reactReady } from '../slack/react.tsx';
import { reduxReady } from '../slack/redux.ts';
import type { MenuTemplateItem } from './elements.ts';
import { placeButtons, withActions } from './toolbar.ts';

export type { MenuTemplateItem };

export type MenuProps = {
  template: MenuTemplateItem[];
  position?: 'top' | 'bottom' | 'left' | 'right';
  /** The element that opens the menu. */
  children?: React.ReactNode;
};

export type MessageMenuContext = { channelId?: string; ts?: string; threadTs?: string; messageContainerType?: string };
export type MessageMenuAction = { id: string; name: string; icon?: string; 'data-qa'?: string; onSelect: () => void };
export type ToolbarAction = { id: string; name: string; icon: string; onSelect: (event: React.MouseEvent) => void };
type ToolbarEntry = { id?: string; name?: unknown; icon?: unknown; slickAction?: ToolbarAction };
export type ToolbarProps = MessageMenuContext & {
  actionsForButtons?: ToolbarEntry[];
  persistActions?: boolean;
  /** Set by a plugin that already merged the plugin buttons into `actionsForButtons`. */
  slickToolbarHandled?: boolean;
};
type ToolbarButtonProps = {
  actionId: string;
  'aria-label': string;
  label: string;
  icon: string;
  'data-qa': string;
  onClick: (event: React.MouseEvent) => void;
};
type MessageMenuProps = MessageMenuContext & {
  actions?: (Record<string, any> & { id?: string; submenuActions?: Record<string, any>[] })[][];
  slickMessageActionsHandled?: boolean;
  autoClogProps?: { uiComponentName?: string };
  onSelectAction?: (...args: any[]) => unknown;
  onTriggerClose?: (event?: unknown) => void;
};
type Provider<T> = (context: MessageMenuContext) => T[];
const messageActions = new Set<Provider<MessageMenuAction>>();
const toolbarActions = new Set<Provider<ToolbarAction>>();

function register<T>(providers: Set<Provider<T>>, provider: Provider<T>): () => void {
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
}

function collect<T extends { id: string }>(providers: Set<Provider<T>>, context: MessageMenuContext): T[] {
  const actions = new Map<string, T>();
  for (const provider of providers) {
    try {
      for (const action of provider(context)) actions.set(action.id, action);
    } catch (error) {
      console.error('[slick] message action provider failed:', error);
    }
  }
  return [...actions.values()];
}

const addMessageActions = (provider: Provider<MessageMenuAction>) => register(messageActions, provider);

const getMessageActions = (context: MessageMenuContext) =>
  collect(messageActions, context).map((action) => ({ ...action, 'data-qa': action['data-qa'] ?? action.id }));

/** The hover toolbar's list with plugin buttons in it, for plugins that filter or reorder it. */
function withToolbarActions(props: ToolbarProps): ToolbarEntry[] | undefined {
  if (props.persistActions || !props.actionsForButtons) return props.actionsForButtons;
  const added = collect(toolbarActions, props).map((action) => ({ ...action, slickAction: action }));
  return withActions<ToolbarEntry>(props.actionsForButtons, added);
}

export const menuReady = (async () => {
  await reactReady;
  const { usePatchVersion, refresh } = await reduxReady;

  // Toolbars already on screen have to pick up a plugin being turned on or off.
  const addToolbarActions = (provider: Provider<ToolbarAction>) => {
    const remove = register(toolbarActions, provider);
    refresh();
    return () => {
      remove();
      refresh();
    };
  };
  patchComponent<MessageMenuProps>('MAMenu', (Original) => (props) => {
    usePatchVersion();
    const { slickMessageActionsHandled, ...nativeProps } = props;
    const custom = getMessageActions(props);
    if (!custom.length || !Array.isArray(props.actions)) return <Original {...nativeProps} />;
    const ids = new Set(
      props.actions.flat().flatMap((action) => [action.id, ...(action.submenuActions ?? []).map((child) => child.id)]),
    );
    const added =
      slickMessageActionsHandled || props.autoClogProps?.uiComponentName !== 'message_actions_menu'
        ? []
        : custom.filter((action) => !ids.has(action.id));
    return (
      <Original
        {...nativeProps}
        actions={added.length ? [...props.actions, added] : props.actions}
        onSelectAction={(event, action, ...rest) => {
          const selected = custom.find((item) => item.id === action.id);
          if (!selected) return props.onSelectAction?.(event, action, ...rest);
          try {
            selected.onSelect();
          } finally {
            props.onTriggerClose?.(event);
          }
          return true;
        }}
      />
    );
  });

  // Registered before any plugin's patch, so this sees the list Slack will actually render.
  const Toolbar = React.createContext<{ order: string[]; actions: ToolbarAction[] } | null>(null);
  const ToolbarButton = lazyComponent<ToolbarButtonProps>('MessageActionButton');
  patchComponent<ToolbarProps>(
    {
      displayName: 'MessageActions',
      filter: (type: any) => typeof type?.prototype?.renderMessageActions === 'function',
    },
    (Original) => (props) => {
      usePatchVersion();
      const { slickToolbarHandled, ...nativeProps } = props;
      const list = slickToolbarHandled ? props.actionsForButtons : withToolbarActions(props);
      const order = list?.map((action) => action.id ?? '') ?? [];
      const custom = list?.flatMap((entry) => entry.slickAction ?? []) ?? [];
      return (
        <Toolbar.Provider value={{ order, actions: custom }}>
          <Original
            {...nativeProps}
            actionsForButtons={custom.length ? list?.filter((entry) => !entry.slickAction) : props.actionsForButtons}
          />
        </Toolbar.Provider>
      );
    },
  );
  patchComponent<{ dataQA?: string; children?: React.ReactNode }>('MessageActionGroup', (Original) => (props) => {
    const toolbar = React.useContext(Toolbar);
    if (!toolbar?.actions.length || props.dataQA !== 'message-actions') return <Original {...props} />;
    const buttons = toolbar.actions.map(({ id, name, icon, onSelect }): [string, React.ReactElement] => [
      id,
      // Wrapped like Slack's own buttons, so styles that lay out or collapse the toolbar catch these too.
      <div
        key={`${id}_button`}
        className="c-message_actions__overflow_item c-message_actions__overflow_item--button"
        role="presentation"
      >
        <ToolbarButton actionId={id} aria-label={name} label={name} icon={icon} data-qa={id} onClick={onSelect} />
      </div>,
    ]);
    // Slack nests its buttons in an array. Flattening it would re-key and remount every one of them.
    const children = (Array.isArray(props.children) ? [...props.children] : [props.children]) as React.ReactNode[];
    const at = children.findIndex(Array.isArray);
    if (at < 0) return <Original {...props} />;
    const keyOf = (child: React.ReactNode) => (React.isValidElement(child) ? String(child.key) : '');
    children[at] = placeButtons(children[at] as React.ReactNode[], keyOf, toolbar.order, new Map(buttons));
    return <Original {...props}>{children}</Original>;
  });

  function Menu({ template, position, children }: MenuProps) {
    const [open, setOpen] = React.useState(false);
    const root = React.useRef<HTMLSpanElement>(null);
    const popup = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
      if (!open) return;
      const anchor = root.current?.getBoundingClientRect();
      const menu = popup.current;
      if (anchor && menu) {
        try {
          menu.showPopover?.();
        } catch (error) {
          console.error('[slick] menu popover could not open:', error);
        }
        const box = menu.getBoundingClientRect();
        const gap = 4;
        const [top, left] =
          position === 'top'
            ? [anchor.top - box.height - gap, anchor.left]
            : position === 'left'
              ? [anchor.top, anchor.left - box.width - gap]
              : position === 'right'
                ? [anchor.top, anchor.right + gap]
                : [anchor.bottom + gap, anchor.left];
        menu.style.top = `${Math.max(gap, Math.min(top, innerHeight - box.height - gap))}px`;
        menu.style.left = `${Math.max(gap, Math.min(left, innerWidth - box.width - gap))}px`;
      }
      const dismiss = (event: MouseEvent) => {
        if (!root.current?.contains(event.target as Node)) setOpen(false);
      };
      const escape = (event: KeyboardEvent) => {
        if (event.key === 'Escape') setOpen(false);
      };
      document.addEventListener('mousedown', dismiss);
      document.addEventListener('keydown', escape);
      root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
      return () => {
        try {
          menu?.hidePopover?.();
        } catch {}
        document.removeEventListener('mousedown', dismiss);
        document.removeEventListener('keydown', escape);
      };
    }, [open, position]);

    const rows = (items: MenuTemplateItem[]): React.ReactNode =>
      items.map((item) => {
        if (item.type === 'separator') return <hr key={item.key} role="separator" />;
        if (item.type === 'header')
          return (
            <div key={item.key} role="presentation" style={{ padding: '6px 12px', fontWeight: 700 }}>
              {item.label}
            </div>
          );
        if (item.type === 'submenu')
          return (
            <details key={item.key}>
              <summary style={{ padding: '6px 12px' }}>{item.label}</summary>
              <div role="menu">{rows(item.template ?? [])}</div>
            </details>
          );
        return (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={(event) => {
              try {
                item.click?.(event);
              } catch (error) {
                console.error(`[slick] menu item ${item.key} failed:`, error);
              } finally {
                setOpen(false);
              }
            }}
            style={{
              display: 'block',
              width: '100%',
              padding: '6px 12px',
              border: 0,
              background: 'transparent',
              color: item.danger ? 'var(--dt_color-content-destructive)' : 'inherit',
              textAlign: 'left',
            }}
          >
            {item.label}
            {item.description && <small style={{ display: 'block' }}>{item.description}</small>}
          </button>
        );
      });

    return (
      <span
        ref={root}
        style={{ display: 'inline-flex', position: 'relative' }}
        onClick={() => setOpen((shown) => !shown)}
      >
        {children}
        {open && (
          <div
            ref={popup}
            popover="manual"
            role="menu"
            style={{
              inset: 'unset',
              position: 'fixed',
              zIndex: 1000,
              minWidth: 180,
              padding: 4,
              border: '1px solid var(--dt_color-otl-ter)',
              borderRadius: 6,
              background: 'var(--dt_color-base-ter, var(--dt_color-base-pry, Canvas))',
              color: 'var(--dt_color-content-pry, CanvasText)',
              boxShadow: '0 4px 16px #0003',
            }}
            onClick={(event) => event.stopPropagation()}
          >
            {rows(template)}
          </div>
        )}
      </span>
    );
  }

  return { Menu, addMessageActions, getMessageActions, addToolbarActions, withToolbarActions };
})();

export type MenuAPI = Awaited<typeof menuReady>;
