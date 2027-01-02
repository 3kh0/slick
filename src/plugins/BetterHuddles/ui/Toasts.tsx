// The full huddle's messages: a stack above the controls that spreads out while you point at it.

import { stackedToasts, type Toast, type ToastKind } from '../toasts.ts';
import { useHuddleUi } from './context.ts';
import { Avatar } from './HuddleCard.tsx';
import { Icon, type IconName } from './icons.tsx';
import { useToastView } from './useToasts.ts';

const GAP = 8;
const PEEK = 10;
const LEAVE_MS = 180;
const SWIPE_AWAY = 60;

const KIND_ICON: Record<ToastKind, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'alert',
  error: 'alert',
};

interface Leaving {
  toast: Toast;
  style: React.CSSProperties;
}

function ToastContent({ toast }: { toast: Toast }) {
  const ui = useHuddleUi();
  const { action, userIds } = toast;
  return (
    <>
      <span className="sbh-toast-icon">
        {userIds?.length ? (
          <Avatar userId={userIds[0]} size={24} speaking={false} />
        ) : (
          <Icon name={toast.icon ?? KIND_ICON[toast.kind]} size={18} />
        )}
      </span>
      <span className="sbh-toast-text">{toast.text}</span>
      {action && (
        <button
          type="button"
          className="sbh-toast-action"
          onClick={() => {
            ui.toasts.dismiss(toast.id);
            action.run(ui);
          }}
        >
          {action.label}
        </button>
      )}
      {toast.ms !== Infinity && (
        <button
          type="button"
          className="sbh-toast-close"
          aria-label="Dismiss message"
          onClick={() => ui.toasts.dismiss(toast.id)}
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </>
  );
}

export function Toasts() {
  const { document: uiDocument, surface, toasts, useCallSurface } = useHuddleUi();
  const view = uiDocument.defaultView!;
  const all = React.useSyncExternalStore(toasts.subscribe, toasts.get);
  const { shown, waiting } = stackedToasts(all, { surface, callSurface: useCallSurface() });
  const { ref, paused: open, handlers } = useToastView<HTMLOListElement>(shown, waiting);
  const bodies = React.useRef(new Map<number, HTMLElement>());
  const [heights, setHeights] = React.useState<ReadonlyMap<number, number>>(new Map());
  const placed = React.useRef<Leaving[]>([]);
  const [leaving, setLeaving] = React.useState<Leaving[]>([]);
  const swiped = React.useRef(new Map<number, number>());

  const heightOf = (toast: Toast) => heights.get(toast.id) ?? 0;
  const front = shown[0] ? heightOf(shown[0]) : 0;
  let above = 0;
  const items = shown.map((toast, index): Leaving => {
    const height = heightOf(toast);
    const style: React.CSSProperties = {
      zIndex: shown.length - index,
      height: (open ? height : front) || undefined,
      transform: open ? `translateY(${-above}px)` : `translateY(${-index * PEEK}px) scale(${1 - index * 0.05})`,
    };
    above += height + GAP;
    return { toast, style };
  });

  // Text wraps differently as the window narrows, which renders this again.
  React.useLayoutEffect(() => {
    const next = new Map([...bodies.current].map(([id, body]) => [id, body.offsetHeight]));
    if (next.size !== heights.size || [...next].some(([id, height]) => heights.get(id) !== height)) setHeights(next);
  });

  const ids = shown.map(({ id }) => id).join();
  React.useLayoutEffect(() => {
    const gone = placed.current.filter(({ toast }) => !shown.some(({ id }) => id === toast.id));
    if (!gone.length) return;
    setLeaving((current) => [...current, ...gone]);
    view.setTimeout(() => {
      setLeaving((current) => current.filter((item) => !gone.includes(item)));
      for (const { toast } of gone) swiped.current.delete(toast.id);
    }, LEAVE_MS);
  }, [ids, view]);
  React.useLayoutEffect(() => {
    placed.current = items;
  });

  const onPointerDown = (event: React.PointerEvent<HTMLLIElement>, toast: Toast) => {
    if (!event.isPrimary || event.button !== 0 || toast.ms === Infinity) return;
    if ((event.target as Element).closest('button')) return;
    const element = event.currentTarget;
    const { pointerId, clientX: start } = event;
    element.setPointerCapture(pointerId);
    element.dataset.swiping = '';
    const onMove = (move: PointerEvent) => {
      element.style.translate = `${move.clientX - start}px 0`;
      element.style.opacity = String(Math.max(0.3, 1 - Math.abs(move.clientX - start) / 240));
    };
    const onEnd = (end: PointerEvent) => {
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onEnd);
      element.removeEventListener('pointercancel', onEnd);
      delete element.dataset.swiping;
      const distance = end.clientX - start;
      if (end.type === 'pointerup' && Math.abs(distance) > SWIPE_AWAY) {
        swiped.current.set(toast.id, distance);
        toasts.dismiss(toast.id);
      }
      element.style.translate = '';
      element.style.opacity = '';
    };
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerup', onEnd);
    element.addEventListener('pointercancel', onEnd);
  };

  return (
    <ol
      ref={ref}
      className="sbh-toasts"
      aria-label="Messages"
      aria-live="polite"
      aria-relevant="additions text"
      style={{ height: shown.length ? (open ? above - GAP : front) : 0 }}
      {...handlers}
    >
      {items.map(({ toast, style }, index) => (
        <li
          key={toast.id}
          className="sbh-toast"
          data-kind={toast.kind}
          data-behind={(!open && index > 0) || undefined}
          style={style}
          onPointerDown={(event) => onPointerDown(event, toast)}
        >
          <div
            className="sbh-toast-body"
            ref={(body) => void (body ? bodies.current.set(toast.id, body) : bodies.current.delete(toast.id))}
          >
            <ToastContent toast={toast} />
          </div>
        </li>
      ))}
      {leaving.map(({ toast, style }) => (
        <li
          key={`leaving-${toast.id}`}
          className="sbh-toast sbh-toast--leaving"
          data-kind={toast.kind}
          aria-hidden="true"
          inert
          style={
            { ...style, '--sbh-toast-swipe': `${(swiped.current.get(toast.id) ?? 0) * 2}px` } as React.CSSProperties
          }
        >
          <div className="sbh-toast-body">
            <ToastContent toast={toast} />
          </div>
        </li>
      ))}
    </ol>
  );
}
