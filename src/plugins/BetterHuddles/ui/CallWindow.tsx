import type { CallLog } from '../callLog.ts';
import { CallLogPanel } from './CallLogPanel.tsx';
import { useCallState, useHuddleUi } from './context.ts';
import { Controls, SidebarTabs } from './Controls.tsx';
import { HuddleCard, MiniStage } from './HuddleCard.tsx';
import { CallTheme, CallReactions } from './CallAppearance.tsx';
import { useCallDialogsMarkup, useNotice } from './CallDialogs.tsx';
import { Sidebar } from './Sidebar.tsx';
import { HiddenSpeakers, Stage, PipStage, useStageView } from './Stage.tsx';
import { useSidebarLayout } from './ThreadPane.tsx';
import { isLeaveShortcut, isSidebarShortcut } from './callNavigation.ts';
import { WindowHeader } from './WindowHeader.tsx';
import { useFullscreen } from './useFullscreen.ts';
import { pipSingleRow, pipShowsGrid, pipShowsMedia, PIP_MENU_HEIGHT } from './windowRect.ts';

const DRAG_THRESHOLD = 4;

function useWindowDrag(view: Window, onMoved: () => void) {
  const { movePip } = useHuddleUi();
  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const origin = event.target as Element;
    if (!event.isPrimary || event.button !== 0 || origin.closest('.sbh-menu, dialog, [popover], [role="separator"]'))
      return;
    const button = origin.closest('button');
    if (button && !button.matches('.sbh-profile-link, .sbh-subtitle') && !origin.matches('.sbh-share-expand')) return;
    event.preventDefault();
    const start = { x: event.screenX, y: event.screenY, left: view.screenX, top: view.screenY };
    const target = event.currentTarget;
    const { pointerId } = event;
    // A click still opens the link. Once dragging, release over the card instead.
    (button ?? target).setPointerCapture(pointerId);
    let moving: Promise<void> | undefined;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      const deltaX = move.screenX - start.x;
      const deltaY = move.screenY - start.y;
      if (!moving) {
        if (Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
        target.setPointerCapture(pointerId);
        target.dataset.dragging = '';
      }
      moving = movePip(view, Math.round(start.left + deltaX), Math.round(start.top + deltaY)).catch((error) =>
        console.warn('[slick] [Better Huddles] could not move picture in picture:', error),
      );
    };
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      delete target.dataset.dragging;
      if (moving) void moving.then(onMoved);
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
  const { call, conversationLabel, document: uiDocument, fitPip, rememberPip, useSettings } = useHuddleUi();
  const { pipLayout, pipHoverControls } = useSettings();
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
  const hover = pipHoverControls && view.matchMedia('(any-hover: hover)').matches;
  const bar = pipSingleRow({ width: size.width, height: compactHeight || size.height }, hover);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const temporary = React.useRef(false);
  const remember = React.useCallback(() => {
    if (!temporary.current) rememberPip(view);
  }, [view, rememberPip]);
  const onPointerDown = useWindowDrag(view, remember);
  const { report, notice } = useNotice(call.log);
  const { dialogs, markup } = useCallDialogsMarkup();
  useLeaveShortcut(view);

  React.useLayoutEffect(() => {
    if (!temporary.current) fitPip(view, null);
  }, [view, fitPip, pipLayout, hover]);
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
      data-single-row={bar || undefined}
      data-hover-controls={(hover && !bar) || undefined}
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
  const { autoHideControls, overlayCaptions } = useSettings();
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
  const { width: viewWidth, height: viewHeight } = useViewSize(view);
  const width = bounds?.width ?? viewWidth;
  const sidebarLayout = useSidebarLayout(windowRef, width);
  const narrow = width < 640;
  const small = narrow && (width < 420 || (bounds?.height ?? viewHeight) < 560);
  const showSidebarPane = !!sidebarPage && state.status === 'connected';
  const classes = ['sbh-window', 'sbh-window--filled'];
  if (bounds) classes.push('sbh-window--docked');
  if (overlayControls) classes.push('sbh-window--auto');
  if (showSidebarPane && !sidebarLayout.overlay) classes.push('sbh-window--sidebar');

  return (
    <section
      ref={windowRef}
      className={classes.join(' ')}
      data-strip={(stage.featured.length > 0 && stage.chosen !== 'grid') || undefined}
      style={
        {
          ...bounds,
          '--sbh-sidebar-width': `${sidebarLayout.width}px`,
          '--sbh-header-height': `${headerHeight}px`,
          '--sbh-footer-height': `${overlayControls && (!state.captionsOn || overlayCaptions) ? 0 : footerHeight}px`,
          '--sbh-caption-bottom':
            overlayControls && overlayCaptions
              ? Math.min(footerHeight, (bounds?.height ?? viewHeight) / 3) + 'px'
              : '0px',
          '--sbh-reaction-offset': `${footerHeight}px`,
        } as React.CSSProperties
      }
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
    >
      <CallTheme />
      <WindowHeader
        headerRef={headerRef}
        view={stage}
        editTopic={dialogs.topic}
        fullscreen={fullscreen}
        onToggleFullscreen={toggleFullscreen}
      />
      <div className="sbh-body">
        <CallReactions />
        {state.status === 'failed' ? (
          <CallFailure message={state.message} log={call.log} onClose={call.dismiss} />
        ) : (
          <Stage view={stage} onToggleFullscreen={toggleFullscreen} />
        )}
      </div>
      {state.status !== 'failed' && (
        <footer
          ref={footerRef}
          className="sbh-footer"
          data-narrow={narrow || undefined}
          data-small={small || undefined}
          data-captions={state.captionsOn || undefined}
        >
          {notice && (
            <p className="sbh-notice" role="status">
              {notice}
            </p>
          )}
          <div className="sbh-footer-start">
            <HiddenSpeakers view={stage} />
          </div>
          <Controls onControlError={report} dialogs={dialogs} width={width} narrow={narrow} small={small} />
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
