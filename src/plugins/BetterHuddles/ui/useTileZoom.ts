import { useHuddleUi } from './context.ts';
import { NO_ZOOM, pan, wheelFactor, zoomAt } from './zoom.ts';

const DRAG_THRESHOLD = 4;

/** Pinch or Ctrl/⌘-scroll to zoom a tile's video; scroll or drag to move around it. */
export function useTileZoom(ref: React.RefObject<HTMLElement | null>, enabled: boolean, height: number) {
  const { call, document: uiDocument } = useHuddleUi();
  const [zoom, setZoom] = React.useState(NO_ZOOM);
  const dragged = React.useRef(false);
  const zoomed = zoom.scale > 1;
  const reset = React.useCallback(() => setZoom(NO_ZOOM), []);

  React.useEffect(() => {
    const tile = ref.current;
    if (!enabled || !tile) return;
    const onWheel = (event: WheelEvent) => {
      const zooming = event.ctrlKey || event.metaKey;
      if (!zooming && !zoomed) return;
      event.preventDefault();
      const box = tile.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - 0.5;
      const y = (event.clientY - box.top) / box.height - 0.5;
      setZoom((current) =>
        zooming
          ? zoomAt(current, wheelFactor(event), x, y)
          : pan(current, -event.deltaX / box.width, -event.deltaY / box.height),
      );
    };
    tile.addEventListener('wheel', onWheel, { passive: false });
    return () => tile.removeEventListener('wheel', onWheel);
  }, [ref, enabled, zoomed]);

  React.useEffect(() => {
    if (!enabled) reset();
  }, [enabled, reset]);

  React.useEffect(() => {
    const view = uiDocument.defaultView!;
    if (!zoomed) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (uiDocument.querySelector('dialog[open], .sbh-menu, [popover]:popover-open:not([role=tooltip])')) return;
      if (ref.current?.querySelector('.sbh-share-pen[aria-pressed="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      reset();
    };
    view.addEventListener('keydown', onKeyDown, true);
    return () => view.removeEventListener('keydown', onKeyDown, true);
  }, [ref, zoomed, uiDocument, reset]);

  // Ask for the resolution the zoomed picture needs, where the sender has it.
  const wanted = zoomed ? height * Math.ceil(zoom.scale) : 0;
  React.useEffect(() => {
    if (!wanted) return;
    call.setVideoDisplayHeight(wanted, 'zoom');
    return () => call.setVideoDisplayHeight(0, 'zoom');
  }, [call, wanted]);

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    dragged.current = false;
    const tile = ref.current;
    if (!zoomed || !tile || !event.isPrimary || event.button !== 0) return;
    const { currentTarget: target, pointerId } = event;
    const box = tile.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    let last = start;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      if (!dragged.current) {
        if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < DRAG_THRESHOLD) return;
        dragged.current = true;
        target.setPointerCapture(pointerId);
      }
      const from = last;
      last = { x: move.clientX, y: move.clientY };
      setZoom((current) => pan(current, (move.clientX - from.x) / box.width, (move.clientY - from.y) / box.height));
    };
    const onEnd = (end: PointerEvent) => {
      if (end.pointerId !== pointerId) return;
      const view = uiDocument.defaultView!;
      view.removeEventListener('pointermove', onMove);
      view.removeEventListener('pointerup', onEnd);
      view.removeEventListener('pointercancel', onEnd);
    };
    const view = uiDocument.defaultView!;
    view.addEventListener('pointermove', onMove);
    view.addEventListener('pointerup', onEnd);
    view.addEventListener('pointercancel', onEnd);
  };

  return { zoom, zoomed, reset, onPointerDown, dragged };
}
