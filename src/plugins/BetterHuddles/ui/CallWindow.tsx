import type { CallLog } from '../callLog.ts';
import { CallLogPanel } from './CallLogPanel.tsx';
import { Captions } from './Captions.tsx';
import { formatHuddleDuration, peopleCountLabel } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { CompactControls, Controls, SidebarTabs } from './Controls.tsx';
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
  moveWindowRect,
  parseWindowRect,
  RESIZE_EDGES,
  resizeWindowFromEdge,
  type ResizeEdge,
  type Viewport,
  type WindowRect,
} from './windowRect.ts';

type InlineLayout = 'page' | 'window' | 'minimized';

const RECT_STORAGE_KEY = 'slick-better-huddles:window';
const DURATION_TICK_MS = 15_000;
const NOTICE_MS = 6_000;

const viewport = (view: Window): Viewport => ({ width: view.innerWidth, height: view.innerHeight });

function loadRect(view: Window): WindowRect {
  try {
    return parseWindowRect(JSON.parse(localStorage.getItem(RECT_STORAGE_KEY) ?? 'null'), viewport(view));
  } catch {
    return parseWindowRect(null, viewport(view));
  }
}

function saveRect(rect: WindowRect): void {
  try {
    localStorage.setItem(RECT_STORAGE_KEY, JSON.stringify(rect));
  } catch (error) {
    // Losing the remembered position only means the next call opens in the default spot.
    console.warn(`[slick] [Better Huddles] couldn't remember the window position: ${(error as Error).message}`);
  }
}

/** The window's rect, kept on screen when the page resizes, plus pointer handlers for move / resize. */
function useWindowRect(view: Window, targetRef: React.RefObject<HTMLElement | null>, compact: boolean) {
  const [rect, setRect] = React.useState(() => loadRect(view));
  const rectRef = React.useRef(rect);
  rectRef.current = rect;

  React.useEffect(() => {
    const keepOnScreen = () => setRect((current) => moveWindowRect(current, 0, 0, viewport(view)));
    view.addEventListener('resize', keepOnScreen);
    return () => view.removeEventListener('resize', keepOnScreen);
  }, [view]);

  React.useLayoutEffect(() => {
    if (!compact) return;
    const fit = () => {
      const bounds = targetRef.current?.getBoundingClientRect();
      if (!bounds) return;
      setRect((current) => {
        const left = Math.max(8, Math.min(current.left, view.innerWidth - bounds.width - 8));
        const top = Math.max(8, Math.min(current.top, view.innerHeight - bounds.height - 8));
        return left === current.left && top === current.top ? current : { ...current, left, top };
      });
    };
    fit();
    view.addEventListener('resize', fit);
    return () => view.removeEventListener('resize', fit);
  }, [compact, view, targetRef, rect.left, rect.top, rect.width, rect.height]);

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
      saveRect(rectRef.current);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const onResizeStart = (edge: ResizeEdge) =>
    dragWith((start, deltaX, deltaY, size) => resizeWindowFromEdge(start, edge, deltaX, deltaY, size));
  return { rect, onMoveStart: dragWith(moveWindowRect), onResizeStart };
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

/** Top right: picture in picture (the floating panel inside Slack), pop out / move into Slack, and full screen. */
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
  const floating = !detached && layout === 'window';
  return (
    <>
      {floating && <HeaderButton label="Minimize" icon="minus" onClick={() => setInlineLayout('minimized')} />}
      <HeaderButton
        label={floating ? 'Exit picture in picture' : 'Picture in picture'}
        icon="picture-in-picture-2"
        pressed={floating}
        onClick={() => setInlineLayout(floating ? 'page' : 'window')}
      />
      {detached ? (
        <HeaderButton label="Move into Slack" icon="minimize-2" onClick={() => moveCall(false)} />
      ) : (
        <HeaderButton label="Open in separate window" icon="square-arrow-out-up-right" onClick={() => moveCall(true)} />
      )}
      {!floating && <HeaderButton label="Full screen" icon="maximize" onClick={onToggleFullscreen} />}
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

export function CallWindow() {
  const {
    call,
    conversationLabel,
    document: uiDocument,
    detached,
    useInlineLayout,
    setInlineLayout,
    useToolbar,
    useSidebar,
    showSidebar,
  } = useHuddleUi();
  const sidebarPage = useSidebar();
  const inlineLayout = useInlineLayout();
  const layout = detached ? 'page' : inlineLayout;
  const expandedLayout = React.useRef<'page' | 'window'>('window');
  if (layout !== 'minimized') expandedLayout.current = layout;
  const state = useCallState();
  const windowRef = React.useRef<HTMLElement>(null);
  const { rect, onMoveStart, onResizeStart } = useWindowRect(
    uiDocument.defaultView!,
    windowRef,
    layout === 'minimized' && state.status !== 'failed',
  );
  const { autoHideControls } = useToolbar();
  useIdleControls(windowRef, autoHideControls && layout !== 'minimized' && state.status === 'connected');
  const { notice, report } = useNotice(call.log);
  const { dialogs, invite, topic, settings } = useCallDialogs();
  const { fullscreen, toggle: toggleFullscreen } = useFullscreen(windowRef);
  React.useEffect(() => {
    if (layout === 'minimized') call.setVideoDisplayHeight(0);
  }, [call, layout, state.status]);
  const minimized = layout === 'minimized' && state.status !== 'failed';
  React.useEffect(() => {
    if (minimized && sidebarPage) void showSidebar(null);
  }, [minimized, sidebarPage, showSidebar]);
  const floating = layout !== 'page' && !fullscreen;
  const viewWidth = useViewWidth(uiDocument.defaultView!);
  const sidebarLayout = useSidebarLayout(windowRef, floating ? rect.width : viewWidth);
  const showSidebarPane = !!sidebarPage && state.status === 'connected';
  const callDialogs = state.status !== 'failed' && (
    <>
      <InvitePeople handle={invite} />
      <HuddleTopic handle={topic} />
      <SettingsDialog handle={settings} onControlError={report} />
    </>
  );

  if (minimized)
    return (
      <section
        ref={windowRef}
        className="sbh-window sbh-window--bar"
        style={{ left: rect.left, top: rect.top }}
        aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
      >
        <WindowHeader onPointerDown={onMoveStart}>
          <HeaderButton
            label="Restore huddle"
            icon="maximize-2"
            onClick={() => setInlineLayout(expandedLayout.current)}
          />
        </WindowHeader>
        <CompactControls
          onControlError={report}
          dialogs={dialogs}
          onRestore={() => setInlineLayout(expandedLayout.current)}
        />
        {callDialogs}
      </section>
    );
  return (
    <section
      ref={windowRef}
      className={`sbh-window${floating ? '' : ' sbh-window--filled'}${showSidebarPane && !sidebarLayout.overlay ? ' sbh-window--sidebar' : ''}`}
      style={
        {
          ...(floating ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : {}),
          '--sbh-sidebar-width': `${sidebarLayout.width}px`,
        } as React.CSSProperties
      }
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
    >
      <WindowHeader onPointerDown={floating ? onMoveStart : undefined}>
        <WindowButtons layout={layout} fullscreen={fullscreen} onToggleFullscreen={toggleFullscreen} />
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
      {callDialogs}
    </section>
  );
}

/** Root of the plugin's React tree: nothing while you're not in (or joining) a huddle. */
export function CallApp() {
  const state = useCallState();
  return state.status === 'idle' ? null : <CallWindow />;
}
