import { useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';
import { attachInk } from './ink.ts';
import { useControlTip } from './useControlTip.ts';

export function SharePen({
  target,
  canDraw,
  width,
  height,
  ratio,
}: {
  target: string;
  canDraw: boolean;
  width: number;
  height: number;
  ratio: number;
}) {
  const { call } = useHuddleUi();
  const { annotations } = call;
  const { allowed } = annotations;
  const enabled = React.useSyncExternalStore(allowed.subscribe, allowed.get).has(target);
  const [active, setActive] = React.useState(false);
  const ref = React.useRef<HTMLCanvasElement>(null);
  const drawing = canDraw && active;
  const label = drawing ? 'Stop drawing' : 'Draw on this screen';
  const tip = useControlTip(label);
  React.useEffect(() => {
    setActive(false);
    if (enabled && ref.current) return attachInk(ref.current, annotations, target, () => setActive(false));
  }, [enabled, target, annotations, canDraw]);
  if (!enabled) return null;
  return (
    <>
      <canvas
        ref={ref}
        className="sbh-ink"
        style={{
          width: Math.min(width, height * ratio),
          height: Math.min(height, width / ratio),
          pointerEvents: drawing ? 'auto' : 'none',
        }}
      />
      {canDraw && (
        <button
          type="button"
          className="sbh-share-pen"
          aria-label={label}
          aria-pressed={drawing}
          {...tip}
          onClick={() => setActive(!drawing)}
        >
          <Icon name="pencil" size={18} />
        </button>
      )}
    </>
  );
}
