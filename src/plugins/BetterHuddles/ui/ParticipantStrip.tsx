type Side = 'left' | 'right' | 'stacked';

export function useStripSize(side: Side, available: number, automatic: number) {
  const stacked = side === 'stacked';
  const [sizes, setSizes] = React.useState<{ width?: number; height?: number }>({});
  const axis = stacked ? 'height' : 'width';
  const max = Math.max(1, Math.floor(available * 0.45));
  const min = Math.min(max, 96, automatic);
  const clamp = (value: number) => Math.min(max, Math.max(min, Math.round(value)));
  const size = clamp(sizes[axis] ?? automatic);
  const resize = (value?: number) =>
    setSizes((current) => ({ ...current, [axis]: value === undefined ? undefined : clamp(value) }));
  const direction = side === 'left' ? 1 : -1;
  const drag = React.useRef(0);
  const coordinate = (event: React.PointerEvent) => direction * (stacked ? event.clientY : event.clientX);
  const handle: React.HTMLAttributes<HTMLDivElement> = {
    role: 'separator',
    'aria-label': 'Resize participant strip',
    'aria-orientation': stacked ? 'horizontal' : 'vertical',
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-valuenow': size,
    title: 'Drag to resize. Double-click to reset.',
    tabIndex: 0,
    onPointerDown(event) {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      drag.current = size - coordinate(event);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(drag.current + coordinate(event));
    },
    onDoubleClick: () => resize(),
    onKeyDown(event) {
      if (event.key === 'Home') resize();
      else if (event.key === 'End') resize(max);
      else if (event.key === (stacked ? 'ArrowUp' : 'ArrowLeft')) resize(size - direction * 24);
      else if (event.key === (stacked ? 'ArrowDown' : 'ArrowRight')) resize(size + direction * 24);
      else return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
  return { size, handle, manualSize: sizes[axis] };
}

export function ParticipantStrip({
  stacked,
  size,
  handle,
  children,
}: {
  stacked: boolean;
  size: number;
  handle: React.HTMLAttributes<HTMLDivElement>;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const strip = ref.current;
    const view = strip?.ownerDocument.defaultView;
    if (!strip || !view || !strip.firstElementChild) return;
    const update = () => {
      const start = stacked ? strip.scrollLeft : strip.scrollTop;
      const end = (stacked ? strip.scrollWidth - strip.clientWidth : strip.scrollHeight - strip.clientHeight) - start;
      strip.toggleAttribute('data-before', start > 1);
      strip.toggleAttribute('data-after', end > 1);
    };
    const observer = new view.ResizeObserver(update);
    observer.observe(strip);
    observer.observe(strip.firstElementChild);
    strip.addEventListener('scroll', update);
    return () => {
      observer.disconnect();
      strip.removeEventListener('scroll', update);
    };
  }, [stacked]);
  return (
    <div className="sbh-strip-pane" style={stacked ? { height: size } : { width: size }}>
      <div className="sbh-strip-resize" {...handle} />
      <aside className="sbh-participant-strip" aria-label="Participants and other screen shares" ref={ref}>
        <div className="sbh-strip-tiles">{children}</div>
      </aside>
    </div>
  );
}
