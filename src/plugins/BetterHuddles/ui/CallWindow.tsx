import type { CallLog } from '../callLog.ts';
import { CallLogPanel } from './CallLogPanel.tsx';
import { Captions } from './Captions.tsx';
import { formatHuddleDuration, peopleCountLabel } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { Controls, SidebarTabs } from './Controls.tsx';
import type { InlineLayout } from './callNavigation.ts';
import { HuddleCard, SpeakerView } from './HuddleCard.tsx';
import type { CallDialogs, DialogHandle } from './dialogs.ts';
import { HuddleTopic } from './HuddleTopic.tsx';
import { Icon, type IconName } from './icons.tsx';
import { InvitePeople } from './InvitePeople.tsx';
import { SettingsDialog, type SettingsHandle } from './SettingsDialog.tsx';
import { Sidebar } from './Sidebar.tsx';
import { Stage } from './Stage.tsx';
import { useSidebarLayout } from './ThreadPane.tsx';
import { useFullscreen } from './useFullscreen.ts';

import {
  clampPipRect,
  moveWindowRect,
  parsePipRect,
  parseWindowRect,
  PIP_CARD_SIZE,
  pipCardWidth,
  pipShowsGrid,
  RESIZE_EDGES,
  resizeWindowFromEdge,
  type ResizeEdge,
  type Viewport,
  type WindowRect,
} from './windowRect.ts';

const RECT_STORAGE_KEY = 'slick-better-huddles:window';
const PIP_STORAGE_KEY = 'slick-better-huddles:pip';
// A press that moves less than this is a click on the card, not a drag.
const DRAG_THRESHOLD = 4;
const DURATION_TICK_MS = 15_000;
const NOTICE_MS = 6_000;

const viewport = (view: Window): Viewport => ({ width: view.innerWidth, height: view.innerHeight });

function loadRect(key: string, view: Window, parse: (saved: unknown, viewport: Viewport) => WindowRect): WindowRect {
  try {
    return parse(JSON.parse(localStorage.getItem(key) ?? 'null'), viewport(view));
  } catch {
    return parse(null, viewport(view));
  }
}

function saveRect(key: string, rect: WindowRect): void {
  try {
    localStorage.setItem(key, JSON.stringify(rect));
  } catch (error) {
    // Losing the remembered position only means the next call opens in the default spot.
    console.warn(`[slick] [Better Huddles] couldn't remember the window position: ${(error as Error).message}`);
  }
}

/** The window's rect, kept on screen when the page resizes, plus pointer handlers for move / resize. */
function useWindowRect(view: Window) {
  const [rect, setRect] = React.useState(() => loadRect(RECT_STORAGE_KEY, view, parseWindowRect));
  const rectRef = React.useRef(rect);
  rectRef.current = rect;

  React.useEffect(() => {
    const keepOnScreen = () => setRect((current) => moveWindowRect(current, 0, 0, viewport(view)));
    view.addEventListener('resize', keepOnScreen);
    return () => view.removeEventListener('resize', keepOnScreen);
  }, [view]);

  const dragWith = (change: typeof moveWindowRect) => (event: React.PointerEvent<HTMLElement>) => {
    // Buttons in the header still click normally.
    if (event.button !== 0 || (event.target as Element).closest('button,select')) return;
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, rect: rectRef.current };
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const onMove = (move: PointerEvent) =>
      setRect(change(start.rect, move.clientX - start.x, move.clientY - start.y, viewport(view)));
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      saveRect(RECT_STORAGE_KEY, rectRef.current);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const onResizeStart = (edge: ResizeEdge) =>
    dragWith((start, deltaX, deltaY, size) => resizeWindowFromEdge(start, edge, deltaX, deltaY, size));
  return { rect, onMoveStart: dragWith(moveWindowRect), onResizeStart };
}

/**
 * Picture in picture: the expanded rect, with the collapsed card along its
 * bottom-left. A press on the card only becomes a drag once it moves, so a
 * plain click still expands or collapses it.
 */
function usePipRect(view: Window, collapsed: boolean) {
  const [rect, setRect] = React.useState(() => loadRect(PIP_STORAGE_KEY, view, parsePipRect));
  const rectRef = React.useRef(rect);
  rectRef.current = rect;
  const collapsedRef = React.useRef(collapsed);
  collapsedRef.current = collapsed;
  const dragged = React.useRef(false);

  React.useLayoutEffect(() => {
    const keepOnScreen = () => setRect((current) => clampPipRect(current, viewport(view), collapsedRef.current));
    keepOnScreen();
    view.addEventListener('resize', keepOnScreen);
    return () => view.removeEventListener('resize', keepOnScreen);
  }, [view, collapsed]);

  const dragWith =
    (change: (start: WindowRect, deltaX: number, deltaY: number) => WindowRect, ignore?: string) =>
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || (ignore && (event.target as Element).closest(ignore))) return;
      event.preventDefault();
      const start = { x: event.clientX, y: event.clientY, rect: rectRef.current };
      dragged.current = false;
      const onMove = (move: PointerEvent) => {
        const deltaX = move.clientX - start.x;
        const deltaY = move.clientY - start.y;
        if (!dragged.current && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
        dragged.current = true;
        setRect(clampPipRect(change(start.rect, deltaX, deltaY), viewport(view), collapsedRef.current));
      };
      const onUp = () => {
        view.removeEventListener('pointermove', onMove);
        view.removeEventListener('pointerup', onUp);
        view.removeEventListener('pointercancel', onUp);
        if (dragged.current) saveRect(PIP_STORAGE_KEY, rectRef.current);
      };
      view.addEventListener('pointermove', onMove);
      view.addEventListener('pointerup', onUp);
      view.addEventListener('pointercancel', onUp);
    };

  return {
    rect,
    onMoveStart: dragWith(
      (start, deltaX, deltaY) => ({ ...start, left: start.left + deltaX, top: start.top + deltaY }),
      '.sbh-card-action',
    ),
    onResizeStart: (edge: ResizeEdge) =>
      dragWith((start, deltaX, deltaY) => resizeWindowFromEdge(start, edge, deltaX, deltaY, viewport(view))),
    /** True once after a press that moved the card, so its click is ignored. */
    wasDragged: () => {
      const moved = dragged.current;
      dragged.current = false;
      return moved;
    },
  };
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

function useViewWidth(view: Window): number {
  const [width, setWidth] = React.useState(() => view.innerWidth);
  React.useEffect(() => {
    const update = () => setWidth(view.innerWidth);
    update();
    view.addEventListener('resize', update);
    return () => view.removeEventListener('resize', update);
  }, [view]);
  return width;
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

/** A control failure (camera blocked, picker cancelled…), shown briefly in the window and kept in the log. */
function useNotice(log: CallLog) {
  const [notice, setNotice] = React.useState('');
  React.useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const report = React.useCallback(
    (prefix: string, error: unknown) => {
      const message = `${prefix}: ${(error as Error)?.message ?? String(error)}`;
      log.add('warn', message);
      setNotice(message);
    },
    [log],
  );
  return { notice, report };
}

function CallFailure({ message, log, onClose }: { message: string; log: CallLog; onClose: () => void }) {
  return (
    <div className="sbh-failure" role="alert">
      <p>{message}</p>
      <button type="button" className="sbh-text-button" onClick={onClose}>
        Close
      </button>
      <CallLogPanel log={log} />
    </div>
  );
}

function useCallMeta(): string {
  const state = useCallState();
  const now = useNow(DURATION_TICK_MS, state.status === 'connected');
  if (state.status === 'failed') return 'Not connected';
  if (state.status !== 'connected') return 'Connecting…';
  return `${peopleCountLabel(state.participants.length)} · ${formatHuddleDuration((now - state.connectedAt) / 1000)}`;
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
      title={label}
      aria-pressed={pressed}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

/** Top right: minimize to the sidebar, picture in picture, pop out / move into Slack, and full screen. */
function WindowButtons({
  layout,
  fullscreen,
  onToggleFullscreen,
}: {
  layout: InlineLayout;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  const { detached, moveCall, setInlineLayout } = useHuddleUi();
  if (fullscreen) return <HeaderButton label="Exit full screen" icon="minimize" onClick={onToggleFullscreen} />;
  return (
    <>
      {!detached && layout === 'page' && (
        <HeaderButton label="Minimize to sidebar" icon="minus" onClick={() => setInlineLayout('minimized')} />
      )}
      <HeaderButton label="Picture in picture" icon="picture-in-picture-2" onClick={() => setInlineLayout('window')} />
      {detached ? (
        <HeaderButton label="Move into Slack" icon="minimize-2" onClick={() => moveCall(false)} />
      ) : (
        <HeaderButton label="Open in separate window" icon="square-arrow-out-up-right" onClick={() => moveCall(true)} />
      )}
      <HeaderButton label="Full screen" icon="maximize" onClick={onToggleFullscreen} />
    </>
  );
}

interface WindowHeaderProps {
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
  children?: React.ReactNode;
}

function WindowHeader({ children, onPointerDown }: WindowHeaderProps) {
  const { conversationLabel } = useHuddleUi();
  const state = useCallState();
  return (
    <header className="sbh-header" onPointerDown={onPointerDown}>
      <span className="sbh-where">
        <span className="sbh-where-name">{conversationLabel(state.channelId)}</span>
        <span className="sbh-meta">{useCallMeta()}</span>
      </span>
      <span className="sbh-header-end">{children}</span>
    </header>
  );
}

function ResizeHandles({
  onResizeStart,
}: {
  onResizeStart: (edge: ResizeEdge) => (event: React.PointerEvent<HTMLElement>) => void;
}) {
  return RESIZE_EDGES.map((edge) => (
    <div
      key={edge}
      className={`sbh-resize sbh-resize--${edge}`}
      onPointerDown={onResizeStart(edge)}
      aria-hidden="true"
    />
  ));
}

/** Invite, topic and settings dialogs, opened from the toolbar, its menus and the sidebar. */
function useCallDialogs() {
  const invite = React.useRef<DialogHandle>(null);
  const topic = React.useRef<DialogHandle>(null);
  const settings = React.useRef<SettingsHandle>(null);
  const dialogs = React.useMemo<CallDialogs>(
    () => ({
      invite: () => invite.current?.open(),
      topic: () => topic.current?.open(),
      settings: (section) => settings.current?.open(section),
    }),
    [],
  );
  return { dialogs, invite, topic, settings };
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

function useCallDialogsMarkup(report: (prefix: string, error: unknown) => void) {
  const state = useCallState();
  const { dialogs, invite, topic, settings } = useCallDialogs();
  const markup = state.status !== 'failed' && (
    <>
      <InvitePeople handle={invite} />
      <HuddleTopic handle={topic} />
      <SettingsDialog handle={settings} onControlError={report} />
    </>
  );
  return { dialogs, markup };
}

/** Picture in picture: the huddle card, which expands into who's talking (everyone, once it's big enough). */
function PipWindow() {
  const { call, conversationLabel, document: uiDocument } = useHuddleUi();
  const state = useCallState();
  const view = uiDocument.defaultView!;
  const [expanded, setExpanded] = React.useState(false);
  const { rect, onMoveStart, onResizeStart, wasDragged } = usePipRect(view, !expanded);
  const { report } = useNotice(call.log);
  const { dialogs, markup } = useCallDialogsMarkup(report);
  const grid = expanded && pipShowsGrid(rect);
  const style = expanded
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : {
        left: rect.left,
        top: rect.top + rect.height - PIP_CARD_SIZE.height,
        width: pipCardWidth(viewport(view)),
      };
  return (
    <section
      className={expanded ? 'sbh-window sbh-pip sbh-pip--expanded' : 'sbh-window sbh-pip'}
      style={style}
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
    >
      {expanded && (
        <div className="sbh-pip-media">
          {grid ? (
            <Stage onControlError={report} onToggleSettings={() => dialogs.settings('video')} />
          ) : (
            <SpeakerView source="pip" />
          )}
        </div>
      )}
      <HuddleCard
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
        onPointerDown={onMoveStart}
        wasDragged={wasDragged}
      />
      {expanded && <ResizeHandles onResizeStart={onResizeStart} />}
      {markup}
    </section>
  );
}

function FullWindow({ layout }: { layout: InlineLayout }) {
  const { call, conversationLabel, document: uiDocument, detached, useToolbar, useSidebar } = useHuddleUi();
  const sidebarPage = useSidebar();
  const state = useCallState();
  const view = uiDocument.defaultView!;
  const windowRef = React.useRef<HTMLElement>(null);
  const { rect, onMoveStart, onResizeStart } = useWindowRect(view);
  const { autoHideControls } = useToolbar();
  useIdleControls(windowRef, autoHideControls && state.status === 'connected');
  const { notice, report } = useNotice(call.log);
  const { dialogs, markup } = useCallDialogsMarkup(report);
  const { fullscreen, toggle: toggleFullscreen } = useFullscreen(windowRef);
  // Only the failure notice floats; the call itself fills its window, or Slack's content area.
  const floating = layout !== 'page' && !fullscreen;
  const docked = !detached && layout === 'page' && !fullscreen;
  const bounds = useWorkspaceBounds(view, docked);
  const viewWidth = useViewWidth(view);
  const sidebarLayout = useSidebarLayout(windowRef, floating ? rect.width : (bounds?.width ?? viewWidth));
  const showSidebarPane = !!sidebarPage && state.status === 'connected';
  let placement: React.CSSProperties = {};
  if (floating) placement = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  else if (docked && bounds) placement = bounds;
  const classes = ['sbh-window'];
  if (!floating) classes.push('sbh-window--filled');
  if (docked && bounds) classes.push('sbh-window--docked');
  if (showSidebarPane && !sidebarLayout.overlay) classes.push('sbh-window--sidebar');

  return (
    <section
      ref={windowRef}
      className={classes.join(' ')}
      style={{ ...placement, '--sbh-sidebar-width': `${sidebarLayout.width}px` } as React.CSSProperties}
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
    >
      <WindowHeader onPointerDown={floating ? onMoveStart : undefined}>
        {state.status !== 'failed' && (
          <WindowButtons layout={layout} fullscreen={fullscreen} onToggleFullscreen={toggleFullscreen} />
        )}
      </WindowHeader>
      <div className="sbh-body">
        {state.status === 'failed' ? (
          <CallFailure message={state.message} log={call.log} onClose={call.dismiss} />
        ) : (
          <Stage onControlError={report} onToggleSettings={() => dialogs.settings('video')} />
        )}
        {state.status === 'connected' && state.captionsOn && <Captions />}
      </div>
      {state.status !== 'failed' && (
        <footer className="sbh-footer">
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
      {floating && <ResizeHandles onResizeStart={onResizeStart} />}
      {markup}
    </section>
  );
}

/** The call in this window: full, picture in picture, or nothing (the sidebar card stands in for it). */
export function CallWindow() {
  const { detached, useInlineLayout } = useHuddleUi();
  const inlineLayout = useInlineLayout();
  const state = useCallState();
  const layout = detached ? 'page' : inlineLayout;
  if (state.status === 'failed') return <FullWindow layout={layout} />;
  if (layout === 'minimized') return null;
  if (layout === 'window') return <PipWindow />;
  return <FullWindow layout={layout} />;
}

/** Root of the plugin's React tree: nothing while you're not in (or joining) a huddle. */
export function CallApp() {
  const state = useCallState();
  return state.status === 'idle' ? null : <CallWindow />;
}
