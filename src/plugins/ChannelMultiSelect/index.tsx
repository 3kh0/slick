import { SlickPlugin, type SlackChannel } from '$slick';
import type { Store } from '../../app/store.ts';
import * as meta from './meta.ts';
import {
  destinations,
  empty,
  sectionName,
  select,
  selectable,
  type Row,
  type Section,
  type Selection,
} from './selection.ts';
import { leaveRestriction, runAction, type Action } from './actions.ts';
import { bindSidebar, type Controls } from './input.ts';
import { NotificationMenu } from './NotificationMenu.tsx';
import { styles } from './styles.ts';

type SidebarProps = { rows: Row[]; isEditMode?: boolean; isFlyout?: boolean };
type ChannelProps = { id: string; channel: SlackChannel };
type Menu = {
  page: 'selection' | 'actions' | 'move' | 'notify';
  x: number;
  y: number;
  section?: Section;
  above?: boolean;
};

export default class ChannelMultiSelect extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly authors = meta.authors;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['alwaysShowCheckboxes'];
  static readonly requiredAPIs = ['redux', 'elements', 'modal'] as const;

  private hideMuted?: (state: unknown) => boolean;
  private leavePermission?: (state: unknown, id: string) => { ok: boolean };
  private Selection = React.createContext<Store<Selection> | null>(null);

  private Checkbox = ({ store, id, name }: { store: Store<Selection>; id: string; name: string }) => {
    const checked = React.useSyncExternalStore(store.subscribe, () => store.get().ids.has(id));
    return (
      <button
        type="button"
        role="checkbox"
        aria-label={`Select #${name}`}
        aria-checked={checked}
        className="slick-cms-check"
        tabIndex={-1}
      />
    );
  };

  private applyStyle() {
    this.api.setStyle(styles(this.config.alwaysShowCheckboxes));
  }

  onSettingsChange() {
    this.applyStyle();
  }

  start() {
    this.applyStyle();
    this.api.patchComponent<SidebarProps>('ChannelSidebar', (Original) => (props) => {
      if (props.isEditMode || props.isFlyout || !Array.isArray(props.rows)) return <Original {...props} />;
      return (
        <this.Sidebar rows={props.rows}>
          <Original {...props} />
        </this.Sidebar>
      );
    });
    this.api.patchComponent<ChannelProps>(
      {
        displayName: 'Channel',
        filter: (component) =>
          typeof component === 'function' &&
          Function.prototype.toString.call(component).includes('getSidebarChannelUiInfo'),
      },
      (Original) => (props) => {
        const store = React.useContext(this.Selection);
        return (
          <>
            <Original {...props} />
            {store && selectable(props.channel) && (
              <this.Checkbox store={store} id={props.id} name={props.channel.name || props.id} />
            )}
          </>
        );
      },
    );
  }

  private channel = (id: string): SlackChannel | undefined => this.api.redux.getRawState()?.channels?.[id];
  private eligible = (id: string) => !!selectable(this.channel(id));
  private canLeave = (id: string) => this.leavePermission?.(this.api.redux.getRawState(), id).ok ?? true;
  private sections = (): Section[] =>
    destinations(this.api.redux.getRawState()?.channelSections?.orderedChannelSectionList ?? []);

  private Sidebar = ({ rows, children }: React.PropsWithChildren<SidebarProps>) => {
    const { SvgIcon, Emoji, Tooltip } = this.api.elements;
    const [selection] = React.useState(() => new this.api.Store(empty));
    const selected = selection.use();
    const [menu, setMenu] = React.useState<Menu>();
    const [progress, setProgress] = React.useState<{ done: number; total: number }>();
    const [failed, setFailed] = React.useState(false);
    const bar = React.useRef<HTMLDivElement>(null);
    const popup = React.useRef<HTMLDivElement>(null);
    const controls = React.useRef<Controls>(null);
    const modal = React.useRef<{ close: () => void } | null>(null);
    const lifecycle = React.useRef<AbortController>(null);
    const count = selected.ids.size;
    const busy = progress !== undefined;
    const selecting = count > 0;

    React.useLayoutEffect(() => {
      if (!selecting) return;
      const sidebar = bar.current?.previousElementSibling;
      sidebar?.classList.add('slick-cms-selecting');
      return () => sidebar?.classList.remove('slick-cms-selecting');
    }, [selecting]);

    function clear() {
      selection.set(empty);
      setFailed(false);
      setMenu(undefined);
    }

    const choose = (row: Row, shift: boolean) => {
      setMenu(undefined);
      setFailed(false);
      selection.update((prev) => select(prev, rows, row, shift, this.eligible));
    };

    const execute = async (action: Action, ids = [...selected.ids]) => {
      const signal = lifecycle.current?.signal;
      if (!signal || signal.aborted || !this.api.isActive() || busy || !ids.length) return;
      const active = () => !signal.aborted && this.api.isActive();
      const updateProgress = (done: number) => setProgress({ done, total: ids.length });
      updateProgress(0);
      setFailed(false);
      const failures = await runAction(
        action,
        ids,
        {
          active,
          signal,
          channel: this.channel,
          canLeave: this.canLeave,
          dispatch: this.api.redux.dispatchThunk,
        },
        updateProgress,
      );
      if (!active()) return;
      setProgress(undefined);
      setFailed(!!failures.size);
      selection.set({ ids: failures });
    };

    const describe = (id: string, forLeave = false) => {
      const channel = this.channel(id);
      return {
        id,
        name: channel?.name || id,
        private: channel?.is_private || channel?.is_group,
        restriction: forLeave ? leaveRestriction(channel, this.canLeave) : undefined,
      };
    };

    const remove = (id: string) => {
      const ids = new Set(selected.ids);
      ids.delete(id);
      if (!ids.size) clear();
      else selection.set({ ids });
    };

    const act = (action: Action) => {
      setMenu(undefined);
      if (action.type !== 'leave') return void execute(action);
      this.leavePermission ??= this.api.getExport<(state: unknown, id: string) => { ok: boolean }>(
        (value) => typeof value === 'function' && value.name === 'canUserLeaveChannelWithReason',
      );
      const channels = Array.from(selected.ids, (id) => describe(id, true));
      const leaving = channels.filter((c) => !c.restriction);
      const total = leaving.length;
      const close = () => {
        modal.current = null;
      };
      modal.current = this.api.modal.openModal({
        title: total ? `Leave ${total} ${total === 1 ? 'channel' : 'channels'}?` : 'No channels you can leave',
        body: (
          <div className="slick-cms-confirm">
            {leaving.some((c) => c.private) && (
              <p>
                <strong>You’ll need an invitation to rejoin private channels.</strong>
              </p>
            )}
            <ul>
              {channels.map((c) => (
                <li key={c.id}>
                  #{c.name} {c.private && <strong>Private</strong>}{' '}
                  {c.restriction && <strong>{c.restriction} · will be skipped</strong>}
                </li>
              ))}
            </ul>
          </div>
        ),
        danger: total > 0,
        showSubmitButton: total > 0,
        cancelText: total ? 'Cancel' : 'Close',
        submitText: total === 1 ? 'Leave channel' : 'Leave channels',
        onSubmit: () => {
          close();
          void execute(
            action,
            leaving.map((c) => c.id),
          );
        },
        onCancel: close,
        onClose: close,
      });
    };

    React.useLayoutEffect(() => {
      controls.current = {
        rows,
        selected,
        busy,
        eligible: this.eligible,
        select: choose,
        clear,
        destinations: this.sections,
        context: (event, row) =>
          setMenu({ page: 'actions', x: event.clientX, y: event.clientY, section: row.channelSection }),
        move: (section) => act({ type: 'move', section }),
      };
    });
    React.useLayoutEffect(() => {
      const sidebar = bar.current?.previousElementSibling;
      if (!(sidebar instanceof HTMLElement) || !sidebar.matches('.p-channel_sidebar')) return;
      const controller = new AbortController();
      lifecycle.current = controller;
      const stop = () => {
        controller.abort();
        modal.current?.close();
      };
      this.api.signal.addEventListener('abort', stop, { once: true });
      bindSidebar(sidebar, () => controls.current!, controller.signal);
      return () => {
        this.api.signal.removeEventListener('abort', stop);
        stop();
      };
    }, []);
    React.useLayoutEffect(() => {
      const node = popup.current;
      if (!menu || !node) return;
      if (!node.matches(':popover-open')) node.showPopover();
      node.style.left = Math.max(6, Math.min(menu.x, window.innerWidth - node.offsetWidth - 6)) + 'px';
      node.style.top =
        Math.max(
          6,
          Math.min(menu.above ? menu.y - node.offsetHeight : menu.y, window.innerHeight - node.offsetHeight - 6),
        ) + 'px';
    }, [menu, count]);
    React.useLayoutEffect(() => {
      if (menu) popup.current?.querySelector('button')?.focus({ preventScroll: true });
    }, [menu]);

    const open = (page: Menu['page']) => {
      if (page === 'notify')
        this.hideMuted ??= this.api.getExport<(state: unknown) => boolean>(
          (value) => typeof value === 'function' && value.name === 'getSidebarShouldHideMutedItems',
        );
      const rect = bar.current!.getBoundingClientRect();
      setMenu(menu?.page === 'actions' ? { ...menu, page } : { page, x: rect.left, y: rect.top - 6, above: true });
    };
    const actions = [
      { label: 'Move to section', icon: 'folder', click: () => open('move') },
      { label: 'Notifications', icon: 'notifications', click: () => open('notify') },
      { label: 'Mark as read', icon: 'check', click: () => act({ type: 'read' }) },
      { label: 'Leave…', icon: 'sign-out', click: () => act({ type: 'leave' }) },
    ];
    const heading =
      menu?.section && rows.find((row) => row.type === 'sectionHeading' && row.channelSection?.id === menu.section?.id);
    return (
      <this.Selection.Provider value={selection}>
        {children}
        <div ref={bar} className="slick-cms" hidden={!count}>
          {count > 0 && (
            <div className="slick-cms-bar" role="group" aria-label="Channel actions">
              {busy ? (
                <span role="status">
                  Updating {progress.done} of {progress.total}…
                </span>
              ) : (
                <>
                  <Tooltip tip={menu ? null : 'Show selected channels'} position="top">
                    <button
                      type="button"
                      className="slick-cms-count"
                      aria-label={count + ' selected, show channels'}
                      aria-expanded={menu?.page === 'selection'}
                      onClick={() => open('selection')}
                    >
                      {count} <span>{failed ? 'failed' : 'selected'}</span> ▾
                    </button>
                  </Tooltip>
                  <button type="button" className="slick-cms-actions" onClick={() => open('actions')}>
                    Actions
                  </button>
                  <div className="slick-cms-tools">
                    {actions.map((a) => (
                      <Tooltip key={a.label} tip={menu ? null : a.label} position="top">
                        <button type="button" aria-label={a.label} onClick={a.click}>
                          <SvgIcon name={a.icon} size={18} />
                        </button>
                      </Tooltip>
                    ))}
                  </div>
                  <Tooltip tip={menu ? null : 'Clear selection (Esc)'} position="top">
                    <button type="button" aria-label="Clear selection" onClick={clear}>
                      <SvgIcon name="close" size={18} />
                    </button>
                  </Tooltip>
                </>
              )}
            </div>
          )}
          {failed && (
            <div className="slick-cms-error" role="alert">
              Couldn’t update {count}. Still selected for retry.
            </div>
          )}
          {menu && (
            <div
              ref={popup}
              className={menu.page === 'notify' ? 'slick-cms-popup slick-cms-notify' : 'slick-cms-popup'}
              popover="auto"
              onToggle={(e) => {
                if (e.newState === 'closed' && !e.currentTarget.matches(':popover-open')) setMenu(undefined);
              }}
            >
              {menu.page === 'selection' ? (
                <ul className="slick-cms-list" aria-label="Selected channels">
                  {Array.from(selected.ids, (id) => describe(id)).map((channel) => (
                    <li key={channel.id}>
                      <SvgIcon name={channel.private ? 'lock' : 'channel'} size={16} />
                      <span>{channel.name}</span>
                      <button
                        type="button"
                        aria-label={`Deselect #${channel.name}`}
                        title="Deselect"
                        onClick={() => remove(channel.id)}
                      >
                        <SvgIcon name="close" size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : menu.page === 'notify' ? (
                <NotificationMenu
                  api={this.api}
                  ids={selected.ids}
                  act={act}
                  hideMuted={this.hideMuted?.(this.api.redux.getRawState()) ?? false}
                />
              ) : (
                <strong>{menu.page === 'move' ? 'Move to section' : `${count} selected`}</strong>
              )}
              {menu.page === 'actions' && (
                <>
                  {actions.map((a) => (
                    <button type="button" key={a.label} onClick={a.click}>
                      <SvgIcon name={a.icon} size={18} />
                      {a.label}
                    </button>
                  ))}
                  {heading && (
                    <button type="button" onClick={() => choose(heading, true)}>
                      {heading.channelIds?.filter(this.eligible).every((id) => selected.ids.has(id))
                        ? 'Deselect section'
                        : 'Select entire section'}
                    </button>
                  )}
                  <small>Shift-click a heading to select its channels.</small>
                </>
              )}
              {menu.page === 'move' &&
                this.sections().map((section) => (
                  <button type="button" key={section.id} onClick={() => act({ type: 'move', section })}>
                    {section.type === 'standard' && section.emoji ? (
                      <Emoji element={{ type: 'emoji', name: section.emoji }} emojiSize="small" isEmojiTooltipHidden />
                    ) : (
                      <SvgIcon
                        name={section.type === 'stars' ? 'star' : section.type === 'channels' ? 'channel' : 'folder'}
                        size={18}
                      />
                    )}
                    {sectionName(section)}
                  </button>
                ))}
            </div>
          )}
        </div>
      </this.Selection.Provider>
    );
  };
}
