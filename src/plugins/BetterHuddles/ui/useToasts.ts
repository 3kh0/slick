import type { Toast } from '../toasts.ts';
import { useHuddleUi } from './context.ts';
import type { ControlError } from './Controls.tsx';

/** A control failure (camera blocked, picker cancelled…), shown where you clicked and kept in the log. */
export function useReport(): ControlError {
  const { call, surface, toasts } = useHuddleUi();
  return React.useCallback(
    (prefix, error, retry) => {
      const text = `${prefix}: ${(error as Error)?.message ?? String(error)}`;
      call.log.add('warn', text);
      toasts.add({
        key: prefix,
        kind: 'error',
        text,
        from: surface,
        action: retry && { label: 'Try again', run: retry },
      });
    },
    [call, surface, toasts],
  );
}

/** Reports what this window shows, and holds the timers while you point at a message or reach it by keyboard. */
export function useToastView<T extends HTMLElement>(shown: readonly Toast[], waiting: readonly Toast[]) {
  const { toasts } = useHuddleUi();
  const ref = React.useRef<T>(null);
  const [paused, setPaused] = React.useState(false);
  const update = React.useCallback(() => {
    const element = ref.current;
    // Blank pop-ups render in quirks mode, where a bare :hover only matches links.
    setPaused(!!element && (element.matches('[class]:hover') || !!element.querySelector(':focus-visible')));
  }, []);
  const ids = (list: readonly Toast[]) => list.map(({ id }) => id).join();
  const shownIds = ids(shown);
  const waitingIds = ids(waiting);
  // A dismissed message takes the focus with it, without a blur event.
  React.useLayoutEffect(update, [update, shownIds]);
  React.useLayoutEffect(() => {
    const parse = (list: string) => (list ? list.split(',').map(Number) : []);
    toasts.watch(ref, { shown: parse(shownIds), waiting: parse(waitingIds), paused });
  }, [toasts, shownIds, waitingIds, paused]);
  React.useEffect(() => () => toasts.watch(ref, null), [toasts]);
  return {
    ref,
    paused,
    handlers: { onPointerEnter: update, onPointerLeave: update, onFocus: update, onBlur: update },
  };
}
