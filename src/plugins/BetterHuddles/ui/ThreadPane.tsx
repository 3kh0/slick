import { unreadReplies } from '../huddleThread.ts';
import { useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { clampThreadWidth, DEFAULT_THREAD_WIDTH, NARROW_WINDOW_WIDTH, parseThreadWidth } from './threadWidth.ts';

const WIDTH_STORAGE_KEY = 'slick-better-huddles:thread-width';
const KEY_STEP = 24;
const FOCUS_WAIT_MS = 5_000;

type BoundaryProps = { children: React.ReactNode; fallback: React.ReactNode };

// Created on first use: plugin modules load before Slack has published its React global.
let ThreadBoundary: React.ComponentClass<BoundaryProps> | null = null;
export function sidebarBoundary(): React.ComponentClass<BoundaryProps> {
  ThreadBoundary ??= class extends React.Component<BoundaryProps, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    componentDidCatch(error: unknown) {
      console.error('[slick] [Better Huddles] Slack’s sidebar failed:', error);
    }
    render() {
      return this.state.failed ? this.props.fallback : this.props.children;
    }
  };
  return ThreadBoundary;
}

function loadWidth(): number {
  try {
    return parseThreadWidth(localStorage.getItem(WIDTH_STORAGE_KEY));
  } catch {
    return DEFAULT_THREAD_WIDTH;
  }
}

function saveWidth(width: number): void {
  try {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(width));
  } catch (error) {
    console.warn(`[slick] [Better Huddles] couldn't remember the thread width: ${(error as Error).message}`);
  }
}

/** Replies posted since you last had the thread open. */
export function useThreadUnread(): number {
  const { useThread, useReplyCount } = useHuddleUi();
  const thread = useThread();
  return unreadReplies(thread, useReplyCount(thread));
}

export interface SidebarLayout {
  width: number;
  /** Too narrow for the sidebar and the stage side by side, so the sidebar covers the stage. */
  overlay: boolean;
  handle: React.HTMLAttributes<HTMLDivElement>;
}

/** The sidebar's remembered width, kept within the call window, and a drag / keyboard handle to change it. */
export function useSidebarLayout(windowRef: React.RefObject<HTMLElement | null>, windowWidth: number): SidebarLayout {
  const [saved, setSaved] = React.useState(loadWidth);
  const width = clampThreadWidth(saved, windowWidth);
  const commit = (next: number) => {
    setSaved(next);
    saveWidth(next);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const start = { x: event.clientX, width };
    let latest = width;
    handle.setPointerCapture(event.pointerId);
    handle.dataset.dragging = '';
    // Set the variable directly while dragging so the call doesn't re-render on every move.
    const onMove = (move: PointerEvent) => {
      latest = clampThreadWidth(start.width + start.x - move.clientX, windowWidth);
      windowRef.current?.style.setProperty('--sbh-sidebar-width', `${latest}px`);
    };
    const onUp = () => {
      delete handle.dataset.dragging;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      commit(latest);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const change = { ArrowLeft: KEY_STEP, ArrowRight: -KEY_STEP }[event.key];
    if (change !== undefined) commit(clampThreadWidth(width + change, windowWidth));
    else if (event.key === 'Home') commit(clampThreadWidth(DEFAULT_THREAD_WIDTH, windowWidth));
    else return;
    event.preventDefault();
  };

  return {
    width,
    overlay: windowWidth > 0 && windowWidth < NARROW_WINDOW_WIDTH,
    handle: {
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': 'Resize sidebar',
      'aria-valuenow': width,
      'aria-valuemin': clampThreadWidth(0, windowWidth),
      'aria-valuemax': clampThreadWidth(Infinity, windowWidth),
      title: 'Drag to resize. Double-click to reset.',
      tabIndex: 0,
      onPointerDown,
      onKeyDown,
      onDoubleClick: () => commit(clampThreadWidth(DEFAULT_THREAD_WIDTH, windowWidth)),
    },
  };
}

/** Focuses Slack's composer once it renders, when the pane was just opened from the toolbar. */
function useComposerFocus(pane: React.RefObject<HTMLElement | null>) {
  const { takeThreadFocus } = useHuddleUi();
  React.useEffect(() => {
    const element = pane.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view || !takeThreadFocus()) return;
    const focus = () => {
      const editor = element.querySelector<HTMLElement>('.ql-editor');
      if (!editor) return false;
      editor.focus();
      return true;
    };
    if (focus()) return;
    const observer = new view.MutationObserver(() => focus() && stop());
    const timer = view.setTimeout(() => stop(), FOCUS_WAIT_MS);
    const stop = () => {
      observer.disconnect();
      view.clearTimeout(timer);
    };
    observer.observe(element, { childList: true, subtree: true });
    return stop;
  }, [pane, takeThreadFocus]);
}

/** Slack's own thread view for the huddle, with a close button over its header. */
export function ThreadChat() {
  const {
    useThread,
    useReplyCount,
    markThreadSeen,
    showSidebar,
    showProfile,
    showThreadInSlack,
    getSlackThread,
    document: uiDocument,
  } = useHuddleUi();
  const thread = useThread();
  const replies = useReplyCount(thread);
  const pane = React.useRef<HTMLDivElement>(null);
  useComposerFocus(pane);
  React.useEffect(() => {
    if (replies !== undefined) markThreadSeen(replies);
  }, [replies, markThreadSeen]);
  const SlackThread = getSlackThread();
  if (!thread || !SlackThread) return null;
  const Boundary = sidebarBoundary();
  // The embedded thread has no profile pane of its own.
  const openMember = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target as Element;
    if (!event.currentTarget.contains(target)) return;
    const sender =
      target.closest('[data-message-sender]') ??
      target
        .closest('.c-message_kit__avatar')
        ?.closest('.c-message_kit__gutter')
        ?.querySelector('[data-message-sender]');
    const id =
      sender?.getAttribute('data-message-sender') ??
      target.closest('a[data-member-id]')?.getAttribute('data-member-id');
    if (!id || !/^[UW][A-Z0-9]+$/.test(id)) return;
    event.preventDefault();
    event.stopPropagation();
    showProfile(id);
  };
  return (
    <div ref={pane} className="sbh-thread" aria-label="Huddle chat" role="region" onClickCapture={openMember}>
      <button
        type="button"
        className="sbh-thread-close"
        onClick={() => void showSidebar(null)}
        aria-label="Close chat"
        title="Close chat"
      >
        <Icon name="x" size={18} />
      </button>
      {/* Slack's pane failing must not take the call down with it. */}
      <Boundary
        key={`${thread.channelId}-${thread.threadTs}`}
        fallback={
          <div className="sbh-thread-failed" role="alert">
            <p>Slack’s thread view couldn’t load here.</p>
            <button type="button" className="sbh-text-button" onClick={() => void showThreadInSlack(thread)}>
              Open in Slack
            </button>
          </div>
        }
      >
        <SlackThread channelId={thread.channelId} threadTs={thread.threadTs} view={uiDocument.defaultView!} />
      </Boundary>
    </div>
  );
}
