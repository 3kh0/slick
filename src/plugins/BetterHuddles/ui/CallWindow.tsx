import type { CallLog } from '../callLog.ts';
import type { ConnectionHealth, PingSample } from '../media/mediaSession.ts';
import { CallLogPanel } from './CallLogPanel.tsx';
import { Captions } from './Captions.tsx';
import { formatHuddleDuration, peopleCountLabel } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { CompactControls, Controls } from './Controls.tsx';
import { Icon } from './icons.tsx';
import { SettingsPanel } from './SettingsPanel.tsx';
import { Stage } from './Stage.tsx';
import { ThreadPane, useThreadLayout } from './ThreadPane.tsx';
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

const SIGNAL_LABEL: Record<ConnectionHealth, string> = {
  good: 'Good connection',
  poor: 'Weak connection',
  bad: 'Poor connection',
  reconnecting: 'Reconnecting…',
};

function PingGraph({ samples, health }: { samples: PingSample[]; health: ConnectionHealth }) {
  const width = 220;
  const height = 64;
  const padTop = 6;
  const padBottom = 6;
  const plotHeight = height - padTop - padBottom;
  const peak = samples.reduce((max, sample) => Math.max(max, sample.ms), 0);
  const scaleMax = Math.max(40, Math.ceil(peak / 20) * 20);
  const mid = Math.round(scaleMax / 2);
  const yOf = (ms: number) => padTop + plotHeight * (1 - Math.min(ms, scaleMax) / scaleMax);
  const points =
    samples.length >= 2
      ? samples
          .map((sample, index) => `${((index / (samples.length - 1)) * width).toFixed(1)},${yOf(sample.ms).toFixed(1)}`)
          .join(' ')
      : samples.length === 1
        ? `0,${yOf(samples[0].ms).toFixed(1)} ${width},${yOf(samples[0].ms).toFixed(1)}`
        : '';

  return (
    <div className="sbh-ping-graph">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1={padTop} x2={width} y2={padTop} className="sbh-ping-grid" />
        <line x1="0" y1={padTop + plotHeight / 2} x2={width} y2={padTop + plotHeight / 2} className="sbh-ping-grid" />
        <line x1="0" y1={padTop + plotHeight} x2={width} y2={padTop + plotHeight} className="sbh-ping-grid" />
        {points && <polyline points={points} className={`sbh-ping-line sbh-ping-line--${health}`} />}
      </svg>
      <span className="sbh-ping-axis sbh-ping-axis--top">{scaleMax}</span>
      <span className="sbh-ping-axis sbh-ping-axis--mid">{mid}</span>
      <span className="sbh-ping-axis sbh-ping-axis--bot">0</span>
    </div>
  );
}

function SignalIndicator({
  health,
  region,
  samples,
}: {
  health: ConnectionHealth;
  region: string;
  samples: PingSample[];
}) {
  const label = SIGNAL_LABEL[health];
  const last = samples.length ? samples[samples.length - 1].ms : null;
  const average = samples.length
    ? Math.round(samples.reduce((sum, sample) => sum + sample.ms, 0) / samples.length)
    : null;
  const ariaLabel = last !== null ? `${label}, ${last} ms ping` : label;

  return (
    <span className="sbh-signal-wrap" tabIndex={0} aria-label={ariaLabel}>
      <span className={`sbh-signal sbh-signal--${health}`} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <div className="sbh-signal-popover" role="tooltip">
        <PingGraph samples={samples} health={health} />
        <div className="sbh-signal-title">
          <strong>{region || label}</strong>
          {region && <span className={`sbh-signal-status sbh-signal-status--${health}`}>{label}</span>}
        </div>
        <div className="sbh-signal-stats">
          <div>
            Average ping: <strong>{average !== null ? `${average} ms` : '—'}</strong>
          </div>
          <div>
            Last ping: <strong>{last !== null ? `${last} ms` : '—'}</strong>
          </div>
        </div>
        <p className="sbh-signal-note">
          {health === 'reconnecting'
            ? 'Connection dropped — trying to reconnect…'
            : 'You may notice delayed audio at 250 ms or higher.'}
        </p>
      </div>
    </span>
  );
}

function useCallMeta(): string {
  const state = useCallState();
  const now = useNow(DURATION_TICK_MS, state.status === 'connected');
  if (state.status === 'failed') return 'Not connected';
  if (state.status !== 'connected') return 'Connecting…';
  if (state.connectionHealth === 'reconnecting') return 'Reconnecting…';
  return `${peopleCountLabel(state.participants.length)} · ${formatHuddleDuration((now - state.connectedAt) / 1000)}`;
}

function PresentationButton() {
  const { detached, moveCall } = useHuddleUi();
  const label = detached ? 'Move into Slack' : 'Open in separate window';
  return (
    <button
      type="button"
      className="sbh-window-switch"
      onClick={() => moveCall(!detached)}
      aria-label={label}
      title={label}
    >
      <Icon name={detached ? 'minimize-2' : 'maximize-2'} size={16} />
      <span>{detached ? 'Move into Slack' : 'Pop out'}</span>
    </button>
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
        <Icon name="headphones" size={18} />
        <span className="sbh-where-name">{conversationLabel(state.channelId)}</span>
      </span>
      <span className="sbh-header-end">
        {state.status === 'connected' && (
          <SignalIndicator health={state.connectionHealth} region={state.mediaRegion} samples={state.pingHistory} />
        )}
        <span className="sbh-meta">{useCallMeta()}</span>
        {children}
      </span>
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

function InlineLayoutSelect() {
  const { useInlineLayout, setInlineLayout } = useHuddleUi();
  const layout = useInlineLayout();
  return (
    <select
      className="sbh-layout-select"
      aria-label="Layout inside Slack"
      value={layout}
      onPointerDown={(event) => event.stopPropagation()}
      onChange={(event) => setInlineLayout(event.currentTarget.value as 'page' | 'window' | 'minimized')}
    >
      <option value="page">Fill Slack</option>
      <option value="window">Floating panel</option>
      <option value="minimized">Minimized bar</option>
    </select>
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

export function CallWindow() {
  const {
    call,
    conversationLabel,
    document: uiDocument,
    detached,
    useInlineLayout,
    setInlineLayout,
    useToolbar,
    useThread,
    closeThread,
  } = useHuddleUi();
  const threadOpen = !!useThread()?.open;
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
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  // Once opened, the panel stays mounted (just hidden) so unapplied shader edits survive closing it.
  const [settingsMounted, setSettingsMounted] = React.useState(false);
  const { autoHideControls } = useToolbar();
  useIdleControls(
    windowRef,
    autoHideControls && !settingsOpen && layout !== 'minimized' && state.status === 'connected',
  );
  const { notice, report } = useNotice(call.log);
  const { fullscreen, toggle: toggleFullscreen } = useFullscreen(windowRef);
  React.useEffect(() => {
    if (layout === 'minimized') call.setVideoDisplayHeight(0);
  }, [call, layout, state.status]);
  const minimized = layout === 'minimized' && state.status !== 'failed';
  React.useEffect(() => {
    if (minimized && threadOpen) closeThread();
  }, [minimized, threadOpen, closeThread]);
  const floating = layout !== 'page' && !fullscreen;
  const viewWidth = useViewWidth(uiDocument.defaultView!);
  const threadLayout = useThreadLayout(windowRef, floating ? rect.width : viewWidth);
  const showThread = threadOpen && state.status === 'connected';
  const toggleSettings = () => {
    setSettingsMounted(true);
    setSettingsOpen(!settingsOpen);
  };

  if (layout === 'minimized' && state.status !== 'failed')
    return (
      <section
        ref={windowRef}
        className="sbh-window sbh-window--bar"
        style={{ left: rect.left, top: rect.top }}
        aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
      >
        <WindowHeader onPointerDown={onMoveStart}>
          <button
            type="button"
            className="sbh-window-switch"
            onClick={() => setInlineLayout(expandedLayout.current)}
            aria-label="Restore huddle"
          >
            Restore
          </button>
          <PresentationButton />
        </WindowHeader>
        <CompactControls onControlError={report} onShowThread={() => setInlineLayout(expandedLayout.current)} />
      </section>
    );
  return (
    <section
      ref={windowRef}
      className={`sbh-window${floating ? '' : ' sbh-window--filled'}${showThread && !threadLayout.overlay ? ' sbh-window--thread' : ''}`}
      style={
        {
          ...(floating ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : {}),
          '--sbh-thread-width': `${threadLayout.width}px`,
        } as React.CSSProperties
      }
      aria-label={`Huddle in ${conversationLabel(state.channelId)}`}
    >
      <WindowHeader onPointerDown={floating ? onMoveStart : undefined}>
        {!fullscreen && (
          <>
            {!detached && <InlineLayoutSelect />}
            <PresentationButton />
          </>
        )}
      </WindowHeader>
      <div className="sbh-body">
        {state.status === 'failed' ? (
          <CallFailure message={state.message} log={call.log} onClose={call.dismiss} />
        ) : (
          <Stage onControlError={report} onToggleSettings={toggleSettings} />
        )}
        {state.status === 'connected' && state.captionsOn && <Captions />}
        {settingsMounted && state.status !== 'failed' && (
          <SettingsPanel hidden={!settingsOpen} onClose={() => setSettingsOpen(false)} onControlError={report} />
        )}
      </div>
      {state.status !== 'failed' && (
        <footer className="sbh-footer">
          {notice && (
            <p className="sbh-notice" role="status">
              {notice}
            </p>
          )}
          <Controls
            onControlError={report}
            fullscreen={fullscreen}
            onToggleFullscreen={toggleFullscreen}
            onToggleSettings={toggleSettings}
          />
        </footer>
      )}
      {showThread && <ThreadPane layout={threadLayout} />}
      {floating && <ResizeHandles onResizeStart={onResizeStart} />}
    </section>
  );
}

/** Root of the plugin's React tree: nothing while you're not in (or joining) a huddle. */
export function CallApp() {
  const state = useCallState();
  return state.status === 'idle' ? null : <CallWindow />;
}
