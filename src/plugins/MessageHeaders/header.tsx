import type { MenuTemplateItem, SlickAPI as API, SlackMember, SlackMessage } from '$slick';
import {
  type ActionEntry,
  actionName,
  type MenuAction,
  mergeActions,
  menuActions,
  pluginActions,
  someoneElse,
} from './actions.ts';
import { arrange, type Item, type Layout, withAppTag } from './layout.ts';
import {
  type Celebration,
  celebrationOf,
  celebrationText,
  cutStatus,
  type Facts,
  factsOf,
  fillLink,
  fillTemplate,
  type StatusContext,
  textOf,
} from './text.ts';

export type Store<T> = { get(): T; set(value: T): void; use(): T };
type Component = React.ComponentType<any>;

/** What Slack hands the component that draws a sender's name. */
type SenderProps = {
  className?: string;
  name?: string;
  overrideNameText?: string;
  userId?: string;
  botId?: string;
  messageTs?: string;
  visible?: boolean;
  isInteractive?: boolean;
  isUnknown?: boolean;
  isNonExistent?: boolean;
  isPriority?: boolean;
  hidePriorityBadge?: boolean;
  hideAppBadge?: boolean;
  suppressColoredNames?: boolean;
  memberIsHuman?: boolean;
  memberIsExternal?: boolean;
  isMemberExternalHuddleGuest?: boolean;
  isWorkflow?: boolean;
  isAgentApp?: boolean;
  isAgentforceAgent?: boolean;
  isHuddleMsg?: boolean;
  isListEditMsg?: boolean;
  isCustomResponse?: boolean;
  isChannelEmail?: boolean;
  isHuddleNoteMsg?: boolean;
  isAiHuddleSummary?: boolean;
  isScheduledHuddleMsg?: boolean;
  isDeleteScheduledHuddleMsg?: boolean;
  isMcpMessage?: boolean;
  mcpAppName?: string;
  mcpAppId?: string;
  mcpAppIconUrl?: string;
  mcpAppBotId?: string;
  mcpAppTeamId?: string;
};
type PreambleProps = { msg?: SlackMessage; children?: React.ReactNode };
type ThreadProps = {
  msg?: SlackMessage & { moved?: unknown };
  adjacent?: boolean;
  visible?: boolean;
  timestampLabel?: React.ReactNode;
  omitTimestamp?: boolean;
  omitLinebreak?: boolean;
  showMcpBadge?: boolean;
};
type Row = {
  time?: React.ReactElement;
  /** The rest of Slack's own header, for messages that keep it. */
  rest: React.ReactNode;
  /** The parts of it that have no item here, such as "moved from" and meeting times. */
  extras: React.ReactNode;
};

const COLORS: Record<string, string> = {
  normal: 'var(--dt_color-content-pry)',
  muted: 'var(--dt_color-content-sec)',
  link: 'var(--dt_color-content-hgl-1)',
};
export const colorOf = (color: string): string => COLORS[color] ?? color;
export const sizeOf = ({ size, px }: Item['options'], layout: Layout): number =>
  size === 'custom' ? px : layout[size];
export function aroundOf({ wrap, before, after }: Item['options']): [string, string] {
  if (wrap === 'paren') return ['(', ')'];
  return wrap === 'custom' ? [before, after] : ['', ''];
}

const CELEBRATIONS = 'display_anniversary_celebration';
export const celebrationsOn = (state: any): boolean =>
  !!(
    state?.enterprisePrefs?.locked_prefs?.[CELEBRATIONS] ?? state?.teamPrefs?.[state.bootData?.team_id]?.[CELEBRATIONS]
  );

const experimentOn = (state: any, name: string): boolean => state?.experiments?.[name]?.group === 'on';
export function useStatusContext(api: API, userId: string | undefined): StatusContext {
  const separateHuddles = !!api.redux.useReduxState((state) => experimentOn(state, 'huddles_status_ultra'));
  const automatic = api.redux.useReduxState((state): StatusContext['automatic'] =>
    userId && experimentOn(state, 'availability_prefs_section') ? state.dndV2?.profileStatuses?.[userId] : undefined,
  );
  return { automatic, separateHuddles };
}

const TIME_PROPS: Record<string, object> = {
  slack: {},
  plain: { meridiem: false },
  relative: { relative: true, customTimestampFormat: undefined },
  dated: { relative: false, customTimestampFormat: 'DATE_UNLESS_TODAY' },
  full: { full: true },
};

/** The format threads use always has AM or PM in it. */
const timeProps = (format: string, { customTimestampFormat }: Record<string, unknown>): object =>
  format === 'plain' && customTimestampFormat
    ? { meridiem: false, customTimestampFormat: 'DATE_UNLESS_TODAY' }
    : TIME_PROPS[format];

const propsOf = (child: React.ReactNode): Record<string, unknown> =>
  React.isValidElement<Record<string, unknown>>(child) ? child.props : {};
// Grouped messages get the same children with `visible: false`.
const isPart = (child: React.ReactNode, ...props: string[]): boolean => {
  const given = propsOf(child);
  return given.visible !== false && props.some((prop) => prop in given);
};
const isSender = (child: React.ReactNode) => isPart(child, 'isInteractive', 'showMcpBadge');
const isTimestamp = (child: React.ReactNode) => isPart(child, 'clickable');
// User Pronouns and Local Time add these; this header has items for both.
const isDuplicate = (child: React.ReactNode) =>
  React.isValidElement(child) && /slick-(pronouns|local-time)$/.test(String(child.key));
const isSpacing = (child: React.ReactNode) =>
  !React.isValidElement(child) || child.type === React.Fragment || child.type === 'br';

/** Messages Slack titles itself, like huddles and hidden ones, keep the header it gives them. */
const keepsOwnHeader = (sender: SenderProps): boolean =>
  !!sender.overrideNameText ||
  sender.isInteractive === false ||
  sender.isUnknown !== false ||
  (!!sender.isNonExistent && !sender.name) ||
  !!sender.isHuddleMsg ||
  !!sender.isScheduledHuddleMsg ||
  !!sender.isDeleteScheduledHuddleMsg ||
  !!sender.isListEditMsg ||
  !!sender.isCustomResponse ||
  !!sender.isMemberExternalHuddleGuest;

const hasAppTag = (sender: SenderProps): boolean =>
  sender.memberIsHuman === false &&
  !sender.hideAppBadge &&
  !sender.isChannelEmail &&
  !sender.isHuddleNoteMsg &&
  !sender.isAiHuddleSummary;

const NAME_ONLY = {
  hideCustomStatus: true,
  hideAppBadge: true,
  hidePriorityBadge: true,
  isMcpMessage: false,
  huddleActivityStatus: undefined,
};

const minuteListeners = new Set<() => void>();
let minuteTimer: ReturnType<typeof setInterval> | undefined;
const everyMinute = (listener: () => void) => {
  minuteListeners.add(listener);
  minuteTimer ??= setInterval(() => minuteListeners.forEach((notify) => notify()), 60_000);
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size) return;
    clearInterval(minuteTimer);
    minuteTimer = undefined;
  };
};
const never = () => () => {};
const minute = () => Math.floor(Date.now() / 60_000);
const zero = () => 0;

const MENU_TTL = 60_000;
const MAX_MENUS = 128;

export function setupHeader(
  api: API,
  layout: Store<Layout>,
  plugins: Store<ActionEntry[]>,
  log: (...args: unknown[]) => void,
) {
  const RowContext = React.createContext<Row | null>(null);
  const MutedContext = React.createContext(false);
  const { SvgIcon, Tooltip, Emoji } = api.elements;

  // ---- Slack's own components --------------------------------------------

  const found = new api.Store<Record<string, Component>>({});
  const wanted = new Set<string>();
  const want = (name: string, search: () => Promise<Component>) => {
    if (wanted.has(name)) return;
    wanted.add(name);
    search().then(
      (component) => found.update((known) => ({ ...known, [name]: component })),
      () => {},
    );
  };
  const useSlack = (name: string): Component | undefined => {
    const component = found.use()[name];
    React.useEffect(() => want(name, () => api.waitForComponent(name)), [name]);
    return component;
  };
  const Slack = ({ part, ...props }: { part: string; [prop: string]: unknown }) => {
    const Part = useSlack(part);
    return Part ? <Part {...props} /> : null;
  };

  // The timestamp of a message is a memo without a name.
  const isMessageTime = (exp: any): boolean =>
    exp?.$$typeof === Symbol.for('react.memo') &&
    typeof exp.type === 'function' &&
    !exp.type.displayName &&
    /customTimestampFormat/.test(String(exp.type)) &&
    /openInTileEligible/.test(String(exp.type));

  // ---- right-click menu actions ------------------------------------------

  type MenuItems = Map<string, MenuAction>;
  const menus = new Map<string, { at: number; stamp: string; items: MenuItems }>();
  const watchers = new Map<string, Set<(items: MenuItems) => void>>();
  const pending = new Map<string, Promise<MenuItems>>();
  const loadMenu = (userId: string, stamp = menus.get(userId)?.stamp ?? ''): Promise<MenuItems> => {
    const loading = pending.get(userId);
    if (loading) return loading;
    const request = api.redux
      .dispatchThunk('getMemberContextMenuTemplate', { id: userId })
      .then((template) => {
        const items = menuActions(template);
        menus.delete(userId);
        if (menus.size >= MAX_MENUS) menus.delete(menus.keys().next().value!);
        menus.set(userId, { at: Date.now(), stamp, items });
        if (api.isActive()) watchers.get(userId)?.forEach((show) => show(items));
        return items;
      })
      .finally(() => pending.delete(userId));
    pending.set(userId, request);
    return request;
  };
  /** Plugins bump the patch version when a nickname or a block changes, and `vip` follows Slack's own list. */
  const useMenu = (userId: string | undefined, needed: boolean, vip: boolean) => {
    const stamp = `${api.redux.usePatchVersion()}:${vip}`;
    const cached = userId && needed ? menus.get(userId) : undefined;
    const [items, setItems] = React.useState(cached?.items);
    const refresh = () => {
      if (!userId || !needed) return;
      loadMenu(userId, stamp).catch((error) => log(`could not read the menu for a sender: ${String(error)}`));
    };
    React.useEffect(() => {
      if (!userId || !needed) return;
      const watching = watchers.get(userId) ?? new Set();
      watchers.set(userId, watching.add(setItems));
      return () => {
        watching.delete(setItems);
        if (!watching.size && watchers.get(userId) === watching) watchers.delete(userId);
      };
    }, [userId, needed]);
    React.useEffect(() => {
      if (!userId || !needed) return;
      if (!cached || cached.stamp !== stamp || Date.now() - cached.at > MENU_TTL) refresh();
      else setItems(cached.items);
    }, [userId, needed, stamp]);
    return { items, refresh };
  };
  const runAction = async (userId: string, action: string, event: unknown) => {
    const item = (await loadMenu(userId)).get(action);
    if (!api.isActive() || !item || item.disabled) return;
    await item.click?.(event);
    if (api.isActive()) await loadMenu(userId);
  };

  /** Finds what plugins add to the menu, so the editor can offer it. */
  const discoverActions = async () => {
    const state = api.redux.getRawState();
    const self = api.members.getCurrentMemberId();
    const members = state?.members ?? {};
    // Slack keeps loaded members on the slice's prototype.
    const loaded = [members, Object.getPrototypeOf(members) ?? {}].flatMap((slice) =>
      Object.values<SlackMember>(slice),
    );
    for (const id of [self, someoneElse(loaded, self)]) {
      if (!id) continue;
      const template = await api.redux.dispatchThunk('getMemberContextMenuTemplate', { id });
      if (!api.isActive()) return;
      const next = mergeActions(plugins.get(), pluginActions(template));
      if (next !== plugins.get()) plugins.set(next);
    }
  };

  // ---- items -------------------------------------------------------------

  const CopyOnClick = ({ text, className, label, children }: any) => {
    const [copied, setCopied] = React.useState(false);
    React.useEffect(() => {
      if (!copied) return;
      const timer = setTimeout(() => setCopied(false), 1500);
      return () => clearTimeout(timer);
    }, [copied]);
    return (
      <Tooltip tip={copied ? 'Copied' : label}>
        <button
          type="button"
          className={className}
          aria-label={label}
          onClick={() => {
            navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              (error) => log(`could not copy: ${String(error)}`),
            );
          }}
        >
          {children(copied)}
        </button>
      </Tooltip>
    );
  };

  const ActionButton = ({
    item,
    size,
    facts,
    userId,
    menu,
  }: {
    item: Item;
    size: number;
    facts: Facts;
    userId: string | undefined;
    menu: ReturnType<typeof useMenu>;
  }) => {
    const { action, face, icon, label, text, url } = item.options;
    const entry = menu.items?.get(action);
    const name = label || actionName(action, text, entry);
    const className = `c-button-unstyled slick-headers__button slick-headers__button--${face}`;
    const inside = (copied = false) => (
      <>
        {face !== 'text' && <SvgIcon name={copied ? 'check' : icon} size={Math.round(size * 1.25)} />}
        {face !== 'icon' && <span>{copied ? 'Copied' : name}</span>}
      </>
    );

    if (action === 'copy')
      return (
        <CopyOnClick text={fillTemplate(text, facts)} className={className} label={name}>
          {inside}
        </CopyOnClick>
      );
    if (action === 'link')
      return (
        <Tooltip tip={name}>
          <a
            href={fillLink(url, facts)}
            target="_blank"
            rel="noopener noreferrer"
            className={className}
            aria-label={name}
          >
            {inside()}
          </a>
        </Tooltip>
      );

    if (!entry || !userId) return null;
    const failed = (error: unknown) => log(`"${name}" failed: ${String(error)}`);
    if (entry.type === 'submenu') {
      return (
        <api.menu.Menu template={(entry.template ?? []) as MenuTemplateItem[]} position="bottom">
          <button
            type="button"
            className={className}
            aria-label={name}
            title={name}
            onPointerEnter={menu.refresh}
            onFocus={menu.refresh}
          >
            {inside()}
          </button>
        </api.menu.Menu>
      );
    }
    return (
      <Tooltip tip={name}>
        <button
          type="button"
          className={className}
          aria-label={name}
          disabled={entry.disabled}
          onClick={(event) => void runAction(userId, action, event).catch(failed)}
        >
          {inside()}
        </button>
      </Tooltip>
    );
  };

  const StatusItem = ({ item, facts, userId }: { item: Item; facts: Facts; userId: string }) => {
    const { status, max } = item.options;
    const tip = (
      <span className="slick-headers__status-tip">
        <Slack part="BaseCustomStatus" memberId={userId} tooltip={false} />
        <Slack part="Connect(BaseCustomStatusExpiration)" memberId={userId} className="c-custom_status__expiration" />
      </span>
    );
    return (
      <>
        {status !== 'text' && facts.statusEmoji && <Slack part="BaseCustomStatus" memberId={userId} />}
        {status !== 'text' && facts.huddle && <Slack part="BaseHuddleStatus" memberId={userId} isInteractive />}
        {status !== 'emoji' && facts.statusText && (
          <Tooltip tip={tip}>
            <span className="slick-headers__status-text">
              <Slack
                part="BaseCustomStatusText"
                memberId={userId}
                text={cutStatus(facts.statusText, max)}
                emojiSize="small"
              />
            </span>
          </Tooltip>
        )}
      </>
    );
  };

  const CelebrationTag = ({ celebration }: { celebration: Celebration }) => {
    const { text, tip, emoji } = celebrationText(celebration);
    return (
      <Tooltip tip={tip}>
        <span className="slick-headers__celebration">
          {text}
          <Emoji element={{ type: 'emoji', name: emoji }} emojiSize="small" isEmojiTooltipHidden />
        </span>
      </Tooltip>
    );
  };

  const Items = ({ Sender, sender, row }: { Sender: Component; sender: SenderProps; row: Row }) => {
    const current = layout.use();
    const userId = sender.userId || undefined;
    const person = !!userId && sender.memberIsHuman !== false && userId !== 'USLACKBOT';
    const items = withAppTag(current.items);
    const has = (type: Item['type'], test?: (options: Item['options']) => boolean) =>
      items.some((item) => item.type === type && (!test || test(item.options)));

    const viewerId = api.members.getCurrentMemberId();
    const member = api.members.useMember(userId ?? '');
    const raw = api.redux.useReduxState<SlackMember | undefined>(() =>
      userId ? api.redux.getRawState()?.members?.[userId] : undefined,
    );
    const viewerZone = api.redux.useReduxState((state) => state.members?.[viewerId ?? '']?.tz);
    const time24 = !!api.redux.useReduxState((state) => state.userPrefs?.time24);
    const watchesPresence = person && has('presence', (options) => options.active);
    const active = !!api.redux.useReduxState(
      (state) => watchesPresence && state.presence?.[userId!]?.presence === 'active',
    );
    const celebrates = !!api.redux.useReduxState(celebrationsOn);
    const ticks = has('localTime', (options) => options.moment === 'now');
    React.useSyncExternalStore(ticks ? everyMinute : never, ticks ? minute : zero);
    const menu = useMenu(
      userId,
      has('button', (options) => options.action !== 'copy' && options.action !== 'link'),
      !!sender.isPriority,
    );
    const statusContext = useStatusContext(api, userId);

    const now = Date.now();
    const facts = factsOf(
      { id: userId ?? sender.botId ?? '', person, name: sender.name ?? '', ts: sender.messageTs },
      member,
      raw,
      { id: viewerId, zone: viewerZone, time24 },
      active,
      now,
      statusContext,
    );

    const vip = !!sender.isPriority && !sender.hidePriorityBadge;
    const celebration =
      person && celebrates && !sender.memberIsExternal && facts.role !== 'Guest'
        ? celebrationOf(member?.profile?.start_date)
        : undefined;
    const badges = ({ options }: Item) => ({
      vip: options.vip && vip,
      app: options.app && hasAppTag(sender),
      via: options.via && !!sender.isMcpMessage,
      celebration: options.celebration ? celebration : undefined,
    });

    const visible = (item: Item): boolean => {
      const { type, options } = item;
      if (options.notMine && facts.self) return false;
      switch (type) {
        case 'status':
          return (
            !!(options.status !== 'text' && (facts.statusEmoji || facts.huddle)) ||
            !!(options.status !== 'emoji' && facts.statusText)
          );
        case 'presence':
          return person && (!options.active || active);
        case 'badges':
          return Object.values(badges(item)).some(Boolean);
        case 'time':
          return !!row.time;
        case 'button':
          if (options.action === 'copy') return !!fillTemplate(options.text, facts);
          if (options.action === 'link') return !!fillLink(options.url, facts);
          return !!menu.items?.has(options.action);
        case 'separator':
        case 'push':
          return true;
        default:
          return !!textOf(item, facts, now);
      }
    };

    const name = (text: string, own = false, plain = true) => (
      <Sender
        {...sender}
        {...NAME_ONLY}
        overrideNameText={own ? undefined : text}
        suppressColoredNames={plain || sender.suppressColoredNames}
      />
    );
    const inside = (item: Item): React.ReactNode => {
      const { type, options } = item;
      switch (type) {
        case 'display':
        case 'full':
        case 'username': {
          const text = textOf(item, facts, now);
          const display = type === 'display';
          // The compact layout can give everyone's name its own color.
          return name(text, display && text === sender.name, !display || options.color !== 'normal');
        }
        case 'status':
          return userId && <StatusItem item={item} facts={facts} userId={userId} />;
        case 'presence':
          return <Slack part="ConnectedPresence" memberId={userId} />;
        case 'badges': {
          const show = badges(item);
          return (
            <>
              {show.vip && <Slack part="PriorityVipBadge" />}
              {show.app && (
                <Slack
                  part="BaseAppBadge"
                  isInSenderLine
                  isWorkflow={sender.isWorkflow}
                  isAgent={sender.isAgentApp}
                  isAgentforce={sender.isAgentforceAgent}
                />
              )}
              {show.via && (
                <Slack
                  part="McpBadge"
                  appName={sender.mcpAppName}
                  appId={sender.mcpAppId}
                  senderName={sender.name}
                  iconUrl={sender.mcpAppIconUrl}
                  botId={sender.mcpAppBotId}
                  homeTeamId={sender.mcpAppTeamId}
                  senderUserId={userId}
                />
              )}
              {show.celebration && <CelebrationTag celebration={show.celebration} />}
            </>
          );
        }
        case 'time':
          return row.time && React.cloneElement(row.time, timeProps(options.format, propsOf(row.time)));
        case 'separator':
          return options.char;
        case 'id':
          return (
            <CopyOnClick text={facts.id} className="c-button-unstyled slick-headers__id" label="Copy ID">
              {(copied: boolean) => (copied ? 'Copied' : facts.id)}
            </CopyOnClick>
          );
        case 'button':
          return <ActionButton item={item} size={sizeOf(options, current)} facts={facts} userId={userId} menu={menu} />;
        case 'push':
          return null;
        default: {
          const text = textOf(item, facts, now);
          return options.click === 'profile' ? name(text) : text;
        }
      }
    };

    const showing = arrange(items, visible);
    const isName = ({ type }: Item) => type === 'display' || type === 'full' || type === 'username';
    const primary = items.find((item) => isName(item) && showing.get(item.id) !== 'hidden');

    return (
      <>
        <span className="slick-headers__hidden">
          <Sender {...sender} visible={false} />
          {row.time && !has('time') && React.cloneElement(row.time, { visible: false } as object)}
        </span>
        <MutedContext.Provider value={true}>
          {items.map((item) => {
            const state = showing.get(item.id);
            const { type, options } = item;
            if (state === 'hidden') {
              // Slack only loads someone's presence and automatic status while these are mounted.
              if (type === 'status' && person && !(options.notMine && facts.self))
                return (
                  <span key={item.id} hidden>
                    <Slack part="BaseCustomStatus" memberId={userId} />
                  </span>
                );
              if (type !== 'presence' || !watchesPresence) return null;
              return (
                <span key={item.id} hidden>
                  {inside(item)}
                </span>
              );
            }
            const [before, after] = type === 'separator' || type === 'push' ? ['', ''] : aroundOf(options);
            return (
              <span
                key={item.id}
                className={`slick-headers__item slick-headers__item--${type}${state === 'hover' ? ' slick-headers__item--on-hover' : ''}`}
                style={{
                  fontSize: sizeOf(options, current),
                  fontWeight: options.weight,
                  color: colorOf(options.color),
                }}
                // Copying a message should give one name and the time, as Slack does.
                data-stringify-ignore={item === primary || type === 'time' ? undefined : ''}
              >
                {before}
                {inside(item)}
                {after}
              </span>
            );
          })}
        </MutedContext.Provider>
        {row.extras}
      </>
    );
  };

  // ---- patches -----------------------------------------------------------

  const Header = ({ row, inline, children }: { row: Row; inline: boolean; children: React.ReactNode }) => {
    const { gap, fit } = layout.use();
    const className = `slick-headers${inline ? ' slick-headers--inline' : ''}${fit === 'cut' ? ' slick-headers--cut' : ''}`;
    return (
      <span className={className} style={{ columnGap: gap }}>
        <RowContext.Provider value={row}>{children}</RowContext.Provider>
      </span>
    );
  };

  // Drawing the row from inside the sender reuses everything Slack worked out about it.
  api.patchComponent<SenderProps>('BaseMessageSender', (Original) => (props) => {
    const row = React.useContext(RowContext);
    if (!row) return <Original {...props} />;
    return (
      <RowContext.Provider value={null}>
        {keepsOwnHeader(props) ? (
          <span className="slick-headers__stock">
            <Original {...props} />
            {row.rest}
          </span>
        ) : (
          <Items key={props.userId} Sender={Original as Component} sender={props} row={row} />
        )}
      </RowContext.Provider>
    );
  });

  // Every sender carries hidden text with an id; the copies must not repeat it.
  for (const name of ['BaseVisuallyHiddenSender', 'BaseVisuallyHiddenMcpAgent'])
    api.patchComponent(
      name,
      (Original) => (props) => (React.useContext(MutedContext) ? null : <Original {...props} />),
    );

  api.patchComponent<PreambleProps>('BroadcastPreamble', (Original) => (props) => {
    const empty = !layout.use().items.length;
    const children = React.Children.toArray(props.children);
    const sender = children.find(isSender);
    if (empty || !props.msg || !sender) return <Original {...props} />;
    const time = children.find(isTimestamp) as React.ReactElement | undefined;
    const rest = children.filter((child) => child !== sender && !isDuplicate(child));
    const extras = rest.filter((child) => child !== time && !isSpacing(child));
    return (
      <Original {...props}>
        <Header row={{ time, rest, extras }} inline={/--compact\b/.test(String(propsOf(sender).className))}>
          {sender}
        </Header>
      </Original>
    );
  });

  api.patchComponent<ThreadProps>('ThreadSenderAndTimestampGeneric', (Original) => (props) => {
    const empty = !layout.use().items.length;
    const MessageSender = useSlack('MessageSender');
    const MessageTime = found.use().time;
    React.useEffect(() => want('time', () => api.waitForExport<Component>(isMessageTime)), []);
    const { msg, omitTimestamp, omitLinebreak } = props;
    if (
      empty ||
      !msg ||
      props.adjacent ||
      props.visible === false ||
      !MessageSender ||
      (!omitTimestamp && !MessageTime)
    )
      return <Original {...props} />;

    const inline = !!omitTimestamp && !!omitLinebreak;
    const time =
      omitTimestamp || !MessageTime ? undefined : (
        <MessageTime msg={msg} relative={false} clickable customTimestampFormat="THREAD_DETAIL_VIEW">
          {props.timestampLabel}
        </MessageTime>
      );
    const meeting = <Slack part="MeetingChannelRootTimeBadge" msg={msg} />;
    const moved = !omitTimestamp && msg.moved ? <Slack part="MessageMovedIndicator" msg={msg} /> : null;
    const extras = (
      <>
        {meeting}
        {moved}
      </>
    );
    const rest = (
      <>
        {'\u00a0\u00a0'}
        {meeting}
        {time}
        {moved}
      </>
    );
    return (
      <Header row={{ time, rest, extras }} inline={inline}>
        <MessageSender
          msg={msg}
          className={inline ? 'p-threads_view_sender--compact' : undefined}
          showMcpBadge={props.showMcpBadge}
        />
      </Header>
    );
  });

  return { discoverActions, Slack };
}

export const HEADER_CSS = `
.slick-headers {
  display: flex; flex-wrap: wrap; align-items: baseline; min-width: 0; min-height: 22px;
}
.slick-headers--cut { flex-wrap: nowrap; }
.slick-headers--inline { display: inline-flex; max-width: 100%; margin: 0 8px 0 -8px; vertical-align: bottom; }
.slick-headers > [data-privacy-mode-sender] {
  display: flex; flex: 1 1 auto; flex-wrap: inherit; align-items: baseline; gap: inherit; min-width: 0;
}
.slick-headers__stock { flex: 1 1 auto; min-width: 0; }
/* Slack's own compact header already has these margins. */
.slick-headers--inline .slick-headers__stock { margin: 0 -8px 0 8px; }
.slick-headers__hidden { position: absolute; }
.slick-headers__item {
  flex: 0 6 auto; min-width: 0; line-height: 1.46668; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.slick-headers__item--display { flex-shrink: 1; }
.slick-headers__item:is(
  .slick-headers__item--time, .slick-headers__item--badges, .slick-headers__item--status, .slick-headers__item--presence,
  .slick-headers__item--separator, .slick-headers__item--button
) { flex-shrink: 0; overflow: visible; }
.slick-headers__item--push { flex: 1 1 0; }
.slick-headers__item--separator { user-select: none; }
.slick-headers__item--on-hover { opacity: 0; }
.c-message_kit__background--hovered .slick-headers__item--on-hover,
.c-message_kit__background:hover .slick-headers__item--on-hover,
.slick-headers__item--on-hover:focus-within { opacity: 1; }
.slick-headers__item :is(.c-message__sender, .c-message__sender_button, .c-timestamp, .c-timestamp__label) {
  font: inherit; color: inherit;
}
.slick-headers__item .c-message__sender { margin: 0; }
.slick-headers__item .p-member_profile_hover_card { display: inline; }
.slick-headers__item .c-message__sender_button { display: inline; }
.slick-headers__item .c-custom_status { margin: 0; vertical-align: baseline; }
.slick-headers__item :is(.c-custom_status, .slick-headers__status-text) :is(.c-emoji, img) { width: 1.2em; height: 1.2em; }
.slick-headers__item--badges { display: inline-flex; align-items: center; align-self: center; gap: 4px; }
.slick-headers__item--badges > * { margin: 0; }
.slick-headers__item--badges .c-app_badge {
  height: auto; margin: 0; padding: 0 0.35em; font-size: 0.7em; line-height: 1.4; vertical-align: baseline;
}
.slick-headers__item--badges [data-qa='priority_vip_badge'] svg { width: 1.2em; height: 1.2em; font-size: inherit; }
.slick-headers__item--presence { align-self: center; display: inline-flex; }
.slick-headers__item--presence .c-presence { display: inline-flex; }
.slick-headers__item--presence svg { width: 1.5em; height: 1.5em; margin: -0.25em; font-size: inherit; }
.slick-headers__item--button { align-self: center; }
.slick-headers__status-text { cursor: default; }
.slick-headers__item--status > * + * { margin-left: 4px; }
.slick-headers__status-tip { display: inline-flex; flex-direction: column; align-items: center; }
.slick-headers__celebration {
  display: inline-flex; align-items: center; gap: 4px; padding: 0 4px; border-radius: 4px; font-size: 0.8em;
  font-weight: 700; color: var(--dt_color-content-pry); background: var(--dt_color-surf-hgl-1);
}
.slick-headers__celebration :is(.c-emoji, img) { width: 1.2em; height: 1.2em; }
.slick-headers__id:hover { text-decoration: underline; }
.slick-headers__button {
  display: inline-flex; align-items: center; gap: 4px; min-width: 22px; height: 22px; justify-content: center;
  border-radius: 4px; color: inherit; line-height: 20px;
}
.slick-headers__button:hover { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.12)); color: var(--dt_color-content-pry); text-decoration: none; }
.slick-headers__button:disabled { opacity: 0.5; }
.slick-headers__button:is(.slick-headers__button--text, .slick-headers__button--both) {
  padding: 0 7px; height: 20px; border: 1px solid var(--dt_color-otl-sec); line-height: 18px;
}
.slick-headers ~ :is(.slick-pronouns, .slick-local-time) { display: none; }
.slick-headers:not(.slick-headers--inline) ~ br { display: none; }
`;
