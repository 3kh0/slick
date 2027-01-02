// The geometry of a moving stage tile. Pure, so it's testable.

/** How a tile looks on screen: its box, and how big its name pill and corners are. */
export interface Pose {
  x: number;
  y: number;
  width: number;
  height: number;
  textScale: number;
}

const CORNER_RADIUS = 12;
const STEPS = 10;
/** The same size as `--sbh-action-size` in the styles. */
const buttonSize = ({ textScale }: Pose) => Math.max(22, 30 * textScale);
/** How small a tile is when it arrives or leaves. */
const AWAY_SCALE = 0.9;

export function poseBetween(from: Pose, to: Pose, progress: number): Pose {
  const mix = (key: keyof Pose) => from[key] + (to[key] - from[key]) * progress;
  return { x: mix('x'), y: mix('y'), width: mix('width'), height: mix('height'), textScale: mix('textScale') };
}

export function shrunk(pose: Pose): Pose {
  const width = pose.width * AWAY_SCALE;
  const height = pose.height * AWAY_SCALE;
  return {
    x: pose.x + (pose.width - width) / 2,
    y: pose.y + (pose.height - height) / 2,
    width,
    height,
    textScale: pose.textScale * AWAY_SCALE,
  };
}

/** Draws a tile laid out at `layout` as `shown`: scaled evenly to cover it, with the rest cropped. */
export function tileFrame(layout: Pose, shown: Pose) {
  const scale = Math.max(shown.width / layout.width, shown.height / layout.height);
  const cropX = Math.max(0, (layout.width - shown.width / scale) / 2);
  const cropY = Math.max(0, (layout.height - shown.height / scale) / 2);
  const x = shown.x + shown.width / 2 - layout.x - layout.width / 2;
  const y = shown.y + shown.height / 2 - layout.y - layout.height / 2;
  const buttonScale = buttonSize(shown) / buttonSize(layout) / scale;
  const radius = (CORNER_RADIUS * shown.textScale) / scale;
  return {
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath: `inset(${cropY}px ${cropX}px round ${radius}px)`,
    borderRadius: `${radius}px`,
    // Keeps the name in the visible corner, at its own size.
    caption: `translate(${cropX}px, ${-cropY}px) scale(${shown.textScale / layout.textScale / scale})`,
    topLeft: `translate(${cropX}px, ${cropY}px) scale(${buttonScale})`,
    topRight: `translate(${-cropX}px, ${cropY}px) scale(${buttonScale})`,
    scale,
    cropped: cropX > 0.5 || cropY > 0.5,
  };
}

export function tileFrames(layout: Pose, from: Pose, to: Pose) {
  return Array.from({ length: STEPS + 1 }, (_, step) => tileFrame(layout, poseBetween(from, to, step / STEPS)));
}

export function samePose(a: Pose, b: Pose): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.textScale === b.textScale;
}
