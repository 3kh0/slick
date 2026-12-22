import { useControlTip } from './useControlTip.ts';
import type { StageEntry } from '../media/stageLayout.ts';
import type { CallLog } from '../callLog.ts';
import { CallLogPanel } from './CallLogPanel.tsx';
import { memberDisplayName } from './callText.ts';
import { Avatar } from './HuddleCard.tsx';
import { callAttendees, formatHuddleDuration, peopleCountLabel } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { Controls, SidebarTabs } from './Controls.tsx';
import { HuddleCard, MiniStage } from './HuddleCard.tsx';
import { CallTheme, CallReactions } from './CallAppearance.tsx';
import { useCallDialogsMarkup, useNotice } from './CallDialogs.tsx';
import { Icon, type IconName } from './icons.tsx';
import { SignalIndicator } from './SignalIndicator.tsx';
import { Sidebar } from './Sidebar.tsx';
import { Stage, PipStage, useStageView } from './Stage.tsx';
import { useSidebarLayout } from './ThreadPane.tsx';
import { isLeaveShortcut, isSidebarShortcut } from './callNavigation.ts';
import { useFullscreen } from './useFullscreen.ts';
import { pipShowsGrid, pipShowsMedia, PIP_MENU_HEIGHT } from './windowRect.ts';

const DRAG_THRESHOLD = 4;
const DURATION_TICK_MS = 15_000;

function useWindowDrag(view: Window, onMoved: () => void) {
  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button, .sbh-menu, .sbh-stage, dialog, [popover]'))
      return;
    const start = { x: event.screenX, y: event.screenY, left: view.screenX, top: view.screenY };
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    let dragged = false;
    const onMove = (move: PointerEvent) => {
      const deltaX = move.screenX - start.x;
      const deltaY = move.screenY - start.y;
      if (!dragged && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
      dragged = true;
      view.moveTo(Math.round(start.left + deltaX), Math.round(start.top + deltaY));
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      if (dragged) onMoved();
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  return onPointerDown;
}

function useViewSize(view: Window) {
  const [size, setSize] = React.useState(() => ({ width: view.innerWidth, height: view.innerHeight }));
  React.useEffect(() => {
    const update = () =>
      setSize((current) =>
        current.width === view.innerWidth && current.height === view.innerHeight
          ? current
          : { width: view.innerWidth, height: view.innerHeight },
      );
    update();
    view.addEventListener('resize', update);
    return () => view.removeEventListener('resize', update);
  }, [view]);
  return size;
}

interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Slack's content area (right of the rail, below the top bar), or null where it can't be found. */
function useWorkspaceBounds(view: Window & typeof globalThis, active: boolean): Bounds | null {
  const [bounds, setBounds] = React.useState<Bounds | null>(null);
  React.useLayoutEffect(() => {
    if (!active) return setBounds(null);
    let element: Element | null = null;
    const observer = new view.ResizeObserver(() => measure());
    function measure() {
      if (!element?.isConnected) {
        observer.disconnect();
        element = view.document.querySelector('.p-client_workspace');
        if (element) observer.observe(element);
      }
      const box = element?.getBoundingClientRect();
      const next = box && box.width > 0 && box.height > 0 ? box : null;
      setBounds((current) =>
        next &&
        current?.left === next.left &&
        current.top === next.top &&
        current.width === next.width &&
        current.height === next.height
          ? current
          : next && { left: next.left, top: next.top, width: next.width, height: next.height },
      );
    }
    measure();
    view.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      view.removeEventListener('resize', measure);
    };
  }, [view, active]);
  return bounds;
}

function useNow(intervalMs: number, active: boolean): number {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, active]);
  return now;
}

function CallFailure({ message, log, onClose }: { message: string; log: CallLog; onClose: () => void }) {
  const [logs, setLogs] = React.useState(false);
  return (
    <div className="sbh-failure" role="alert">
      <p>{message}</p>
      <button type="button" className="sbh-text-button" onClick={onClose}>
        Close
      </button>
      <button type="button" className="sbh-text-button" aria-expanded={logs} onClick={() => setLogs(!logs)}>
        {logs ? 'Hide logs' : 'Show logs'}
      </button>
      {logs && <CallLogPanel log={log} />}
    </div>
  );
}

function useCallMeta(): string {
  const state = useCallState();
  const now = useNow(DURATION_TICK_MS, state.status === 'connected');
  if (state.status === 'failed') return 'Not connected';
  if (state.status !== 'connected') return state.rejoining ? 'Rejoining…' : 'Connecting…';
  if (state.reconnecting) return 'Reconnecting…';
  return `${peopleCountLabel(callAttendees(state).length)} · ${formatHuddleDuration((now - state.connectedAt) / 1000)}`;
}

interface HeaderButtonProps {
  label: string;
  icon: IconName;
  onClick: () => void;
  pressed?: boolean;
}

function HeaderButton({ label, icon, onClick, pressed }: HeaderButtonProps) {
  return (
    <button
      type="button"
      className="sbh-header-button"
      onClick={onClick}
      aria-label={label}
      {...useControlTip(label)}
      aria-pressed={pressed}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

/** Top right: minimize to the sidebar, picture in picture, pop out / move into Slack, and full screen. */
function WindowButtons({ fullscreen, onToggleFullscreen }: { fullscreen: boolean; onToggleFullscreen: () => void }) {
  const { surface, moveCall, setInlineLayout } = useHuddleUi();
  if (fullscreen) return <HeaderButton label="Exit full screen" icon="minimize" onClick={onToggleFullscreen} />;
  return (
    <>
      {surface === 'slack' && (
        <HeaderButton label="Minimize to sidebar" icon="minus" onClick={() => setInlineLayout('minimized')} />
      )}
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

function FocusButton({ entry, pressed, select }: { entry: StageEntry; pressed: boolean; select: () => void }) {
  const name = memberDisplayName(useHuddleUi().useMember(entry.userId ?? ''));
  const label = entry.pinned ? 'Focus on ' + name : 'Show screen shared by ' + name;
  return (
    <button
      type="button"
      className="sbh-header-button sbh-focus-button"
      aria-label={label}
      {...useControlTip(pressed ? 'Return to the participant strip' : label)}
      aria-pressed={pressed}
      onClick={select}
    >
      <Avatar userId={entry.userId} size={22} speaking={false} />
      <span className="sbh-focus-badge">
        <Icon name={entry.pinned ? 'pin' : 'monitor-up'} size={12} />
      </span>
    </button>
  );
}

function StageSwitcher({ view }: { view: ReturnType<typeof useStageView> }) {
  const { featured, select, chosen } = view;
  if (!featured.length) return null;
  const subject = featured.every((entry) => entry.pinned)
    ? 'pinned people'
    : featured.some((entry) => entry.pinned)
      ? 'pins and screens'
      : 'screens';
  return (
    <div className="sbh-share-switch" role="group" aria-label="Huddle layout">
      <HeaderButton
        label="Show everyone in a grid"
        icon="grid-2x2"
        pressed={chosen === 'grid'}
        onClick={() => select('grid')}
      />
      <HeaderButton
        label={`Show ${subject} with a participant strip`}
        icon="participant-strip"
        pressed={chosen === 'shares'}
        onClick={() => select('shares')}
      />
      {featured.length > 1 && (
        <div className="sbh-focus-list">
          {featured.map((entry) => (
            <FocusButton
              key={entry.key}
              entry={entry}
              pressed={chosen === entry.key}
              select={() => select(chosen === entry.key ? 'shares' : entry.key)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function WindowHeader({
  children,
  editTopic,
  headerRef,
}: {
  children?: React.ReactNode;
  editTopic: () => void;
  headerRef: React.RefObject<HTMLElement | null>;
}) {
  const { conversationLabel, openChannel, copyHuddleLink, useTopic } = useHuddleUi();
  const topic = useTopic();
  const [copied, setCopied] = React.useState('Copy link');
  const state = useCallState();
  return (
    <header ref={headerRef} className="sbh-header">
      <span className="sbh-where">
        <button type="button" className="sbh-where-name" onClick={() => void openChannel()}>
          {conversationLabel(state.channelId)}
        </button>
        {state.roomId && (
          <HeaderButton
            label={copied}
            icon={copied === 'Copied' ? 'check' : 'link'}
            onClick={() =>
              void copyHuddleLink(state.roomId)
                .then(
                  () => setCopied('Copied'),
                  () => setCopied('Copy failed'),
                )
                .finally(() => setTimeout(() => setCopied('Copy link'), 1800))
            }
          />
        )}
        {topic && (
          <button type="button" className="sbh-where-name sbh-topic-name" title={topic} onClick={editTopic}>
            {topic}
          </button>
        )}
        <span className="sbh-meta">{useCallMeta()}</span>
      </span>
      <span className="sbh-header-end">
        {state.status === 'connected' && <SignalIndicator />}
        {children}
      </span>
    </header>
  );
}

function useIdleControls(ref: React.RefObject<HTMLElement | null>, enabled: boolean) {
  React.useEffect(() => {
    const element = ref.current;
    const view = element?.ownerDocument.defaultView;
    if (!enabled || !element || !view) return;
    const keys = element.ownerDocument;
    let timer: number;
    const wake = () => {
      element.removeAttribute('data-idle');
      view.clearTimeout(timer);
      timer = view.setTimeout(() => element.setAttribute('data-idle', ''), 3000);
    };
    wake();
    element.addEventListener('pointermove', wake);
    element.addEventListener('pointerdown', wake);
    keys.addEventListener('keydown', wake, true);
    element.addEventListener('focusin', wake);
    return () => {
      view.clearTimeout(timer);
      element.removeAttribute('data-idle');
      element.removeEventListener('pointermove', wake);
      element.removeEventListener('pointerdown', wake);
      keys.removeEventListener('keydown', wake, true);
      element.removeEventListener('focusin', wake);
    };
  }, [enabled, ref]);
}

function useSidebarShortcut(view: Window, enabled: boolean, report: (prefix: string, error: unknown) => void) {
  const { useSidebar, showSidebar } = useHuddleUi();
  const page = useSidebar();
  React.useEffect(() => {
    if (!enabled || !page) return;
    const close = (event: KeyboardEvent) => {
      if (event.repeat || !isSidebarShortcut(event, view.navigator.platform.startsWith('Mac'))) return;
      event.preventDefault();
      event.stopPropagation();
      void showSidebar(null).catch((err) => report("Couldn't close sidebar", err));
    };
    view.addEventListener('keydown', close, true);
    return () => view.removeEventListener('keydown', close, true);
  }, [view, page, enabled, report, showSidebar]);
}

/** In the call's own windows; in Slack's, Slack's handling of the shortcut leaves (see patchJoinedState). */
function useLeaveShortcut(view: Window) {
  const { call, surface } = useHuddleUi();
  React.useEffect(() => {
    if (surface === 'slack') return;
    const mac = view.navigator.platform.startsWith('Mac');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !isLeaveShortcut(event, mac)) return;
      event.preventDefault();
      event.stopPropagation();
      void call.leave();
    };
    view.addEventListener('keydown', onKeyDown, true);
    return () => view.removeEventListener('keydown', onKeyDown, true);
  }, [view, surface, call]);
}

/**
 * Picture in picture, in its own small window: the huddle card, which expands
 * into a small view of who's there (the full stage, once the window is big enough).
 */
function PipWindow() {
  const { call, conversationLabel, document: uiDocument, fitPip, rememberPip } = useHuddleUi();
  const state = useCallState();
  const view = uiDocument.defaultView!;
  const size = useViewSize(view);
  const [compactHeight, setCompactHeight] = React.useState(0);
  const onMenuChange = React.useCallback(
    (open: boolean) => {
      setCompactHeight(open && !pipShowsMedia(view.innerHeight) ? view.innerHeight : 0);
    },
    [view],
  );
  const expanded = !compactHeight && pipShowsMedia(size.height);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const temporary = React.useRef(false);
  const remember = React.useCallback(() => {
    if (!temporary.current) rememberPip(view);
  }, [view, rememberPip]);
  const onPointerDown = useWindowDrag(view, remember);
  const { report, notice } = useNotice(call.log);
  const { dialogs, markup } = useCallDialogsMarkup();
  useLeaveShortcut(view);

  React.useLayoutEffect(() => fitPip(view, null), [view, fitPip]);
  React.useEffect(() => {
    const toggle = () => setDialogOpen(!!uiDocument.querySelector('dialog[open], .sbh-toolbar-picker:popover-open'));
    uiDocument.addEventListener('toggle', toggle, true);
    view.addEventListener('resize', remember);
    view.addEventListener('pagehide', remember);
    return () => {
      uiDocument.removeEventListener('toggle', toggle, true);
      view.removeEventListener('resize', remember);
      view.removeEventListener('pagehide', remember);
    };
  }, [view, uiDocument, remember]);
  React.useLayoutEffect(() => {
    const panel = compactHeight
      ? 'menu'
      : dialogOpen || uiDocument.querySelector('dialog[open], .sbh-toolbar-picker:popover-open')
        ? 'dialog'
        : null;
    if (!!panel === temporary.current || (panel === 'dialog' && view.innerHeight >= PIP_MENU_HEIGHT)) return;
    if (panel) remember();
    temporary.current = !!panel;
    fitPip(view, panel);
  }, [compactHeight, dialogOpen, fitPip, view, uiDocument, remember]);

  return (
    <section
      className={`sbh-window sbh-window--filled sbh-pip${expanded ? ' sbh-pip--expanded' : ''}`}
      style={compactHeight ? ({ '--sbh-card-height': compactHeight + 'px' } as React.CSSProperties) : undefined}
      data-menu-below={compactHeight ? '' : undefined}
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
      onPointerDown={onPointerDown}
    >
      {expanded && <CallTheme />}
      {expanded && (
        <div className="sbh-pip-media">
          <CallReactions />
          {pipShowsGrid(size) ? <PipStage /> : <MiniStage source="pip" />}
        </div>
      )}
      <HuddleCard
        expanded={expanded}
        dialogs={dialogs}
        onControlError={report}
        errorNotice={notice}
        onMenuChange={onMenuChange}
      />
      {markup}
    </section>
  );
}

function useBarHeight(ref: React.RefObject<HTMLElement | null>, view: Window & typeof globalThis, shown: boolean) {
  const [height, setHeight] = React.useState(0);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!shown || !element) return;
    setHeight(element.offsetHeight);
    const observer = new view.ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, view, shown]);
  return shown ? height : 0;
}

function FullWindow() {
  const { call, conversationLabel, document: uiDocument, surface, useSettings, useSidebar } = useHuddleUi();
  const sidebarPage = useSidebar();
  const stage = useStageView();
  const { state } = stage;
  const view = uiDocument.defaultView!;
  const windowRef = React.useRef<HTMLElement>(null);
  const headerRef = React.useRef<HTMLElement>(null);
  const footerRef = React.useRef<HTMLElement>(null);
  const { autoHideControls } = useSettings();
  const overlayControls = autoHideControls && state.status === 'connected';
  const headerHeight = useBarHeight(headerRef, view, overlayControls);
  const footerHeight = useBarHeight(footerRef, view, state.status !== 'failed');
  useIdleControls(windowRef, overlayControls);
  const { notice: errorNotice, report } = useNotice(call.log);
  const peerNotice = useHuddleUi().useCallNotice();
  const notice = errorNotice || peerNotice;
  const { dialogs, markup } = useCallDialogsMarkup();
  useSidebarShortcut(view, state.status === 'connected', report);
  useLeaveShortcut(view);
  const { fullscreen, toggle: toggleFullscreen } = useFullscreen(windowRef);
  // In Slack's window the call covers its content area; its own window it fills.
  const bounds = useWorkspaceBounds(view, surface === 'slack' && !fullscreen);
  const viewWidth = useViewSize(view).width;
  const sidebarLayout = useSidebarLayout(windowRef, bounds?.width ?? viewWidth);
  const showSidebarPane = !!sidebarPage && state.status === 'connected';
  const classes = ['sbh-window', 'sbh-window--filled'];
  if (bounds) classes.push('sbh-window--docked');
  if (overlayControls) classes.push('sbh-window--auto');
  if (showSidebarPane && !sidebarLayout.overlay) classes.push('sbh-window--sidebar');

  return (
    <section
      ref={windowRef}
      className={classes.join(' ')}
      style={
        {
          ...bounds,
          '--sbh-sidebar-width': `${sidebarLayout.width}px`,
          '--sbh-header-height': `${headerHeight}px`,
          '--sbh-footer-height': `${overlayControls ? 0 : footerHeight}px`,
          '--sbh-reaction-offset': `${footerHeight}px`,
        } as React.CSSProperties
      }
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
    >
      <CallTheme />
      <WindowHeader headerRef={headerRef} editTopic={dialogs.topic}>
        <StageSwitcher view={stage} />
        {state.status !== 'failed' && <WindowButtons fullscreen={fullscreen} onToggleFullscreen={toggleFullscreen} />}
      </WindowHeader>
      <div className="sbh-body">
        <CallReactions />
        {state.status === 'failed' ? (
          <CallFailure message={state.message} log={call.log} onClose={call.dismiss} />
        ) : (
          <Stage view={stage} />
        )}
      </div>
      {state.status !== 'failed' && (
        <footer ref={footerRef} className="sbh-footer">
          {notice && (
            <p className="sbh-notice" role="status">
              {notice}
            </p>
          )}
          <span className="sbh-footer-start" />
          <Controls onControlError={report} dialogs={dialogs} />
          <span className="sbh-footer-end">
            <SidebarTabs onControlError={report} />
          </span>
        </footer>
      )}
      {showSidebarPane && <Sidebar layout={sidebarLayout} dialogs={dialogs} />}
      {markup}
    </section>
  );
}

/** The call on this surface: full, picture in picture, or nothing (the sidebar card stands in for it). */
export function CallWindow() {
  const { surface, useInlineLayout } = useHuddleUi();
  const inlineLayout = useInlineLayout();
  const state = useCallState();
  if (surface === 'pip') return <PipWindow />;
  if (state.status !== 'failed' && surface === 'slack' && inlineLayout === 'minimized') return null;
  return <FullWindow />;
}

/** Root of the plugin's React tree: nothing while you're not in (or joining) a huddle. */
export function CallApp() {
  const state = useCallState();
  useHuddleUi().useInviteDeclines(state.roomId);
  return state.status === 'idle' ? null : <CallWindow />;
}
