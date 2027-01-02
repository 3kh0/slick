import { poseBetween, samePose, shrunk, tileFrame, tileFrames, type Pose } from './tilePose.ts';

const MOVE: KeyframeAnimationOptions = { id: 'sbh-move', duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
const LEAVE: KeyframeAnimationOptions = { id: 'sbh-leave', duration: 200, easing: 'ease-out', fill: 'forwards' };
/** What keeps its size in a corner while the tile under it scales. */
const CORNERS = [
  ['.sbh-caption', 'caption'],
  ['.sbh-corner', 'topRight'],
  ['.sbh-share-expand:not(.sbh-camera-expand) > span', 'topRight'],
  ['.sbh-camera-expand > span', 'topLeft'],
] as const;

interface Placed {
  tile: HTMLElement;
  pose: Pose;
  from: Pose;
  move: Animation[];
  scroller: HTMLElement | null;
  scrollLeft: number;
  scrollTop: number;
}

/** Where a tile is on screen right now, partway through a move or scrolled since. */
function shownPose({ pose, from, move, scroller, scrollLeft, scrollTop }: Placed): Pose {
  const shown = move.length ? poseBetween(from, pose, move[0].effect?.getComputedTiming().progress ?? 1) : { ...pose };
  if (scroller?.isConnected) {
    shown.x += scrollLeft - scroller.scrollLeft;
    shown.y += scrollTop - scroller.scrollTop;
  }
  return shown;
}

function startMove(tile: HTMLElement, pose: Pose, from: Pose): Animation[] {
  const frames = tileFrames(pose, from, pose);
  const cropped = frames.some((frame) => frame.cropped);
  const move = [
    tile.animate(
      frames.map(({ transform, clipPath }) => (cropped ? { transform, clipPath } : { transform })),
      MOVE,
    ),
  ];
  if (!cropped)
    move.push(
      tile.animate(
        frames.map(({ borderRadius }) => ({ borderRadius })),
        MOVE,
      ),
    );
  for (const [selector, corner] of CORNERS) {
    const held = tile.querySelector(selector)?.animate(
      frames.map((frame) => ({ transform: frame[corner] })),
      MOVE,
    );
    if (held) move.push(held);
  }
  // The speaking outline scales with the tile; by this much it looks wrong, so it waits.
  if (Math.abs(Math.log2(frames[0].scale)) > 0.5)
    move.push(tile.animate({ opacity: [0, 0, 1] }, { ...MOVE, pseudoElement: '::after' }));
  return move;
}

function isVisibleIn(scroller: HTMLElement | null, { x, y, width, height }: Pose): boolean {
  if (!scroller?.isConnected) return true;
  const box = scroller.getBoundingClientRect();
  return x < box.right && x + width > box.left && y < box.bottom && y + height > box.top;
}

/** Puts a tile React has removed behind the others while it fades. */
function fadeAway(layer: HTMLElement, { tile, pose }: Placed, shown: Pose, frame: HTMLCanvasElement | undefined) {
  const box = layer.getBoundingClientRect();
  if (frame) tile.querySelector('video')?.replaceWith(frame);
  tile.inert = true;
  tile.removeAttribute('data-stage-key');
  Object.assign(tile.style, {
    position: 'absolute',
    left: `${pose.x - box.left}px`,
    top: `${pose.y - box.top}px`,
  });
  layer.append(tile);
  const leaving = tile.animate(
    [tileFrame(pose, shown), tileFrame(pose, shrunk(shown))].map(({ transform, clipPath }, index) => ({
      transform,
      clipPath,
      opacity: 1 - index,
    })),
    LEAVE,
  );
  leaving.addEventListener('finish', () => tile.remove());
}

/**
 * Animates tiles between layouts. `bounds` is the stage's own size, empty until it's
 * measured; while you drag
 * something to resize (the window, the sidebar or the strip, `manualSize`), tiles follow at once.
 */
export function useTileMotion(
  ref: React.RefObject<HTMLElement | null>,
  leavingRef: React.RefObject<HTMLElement | null>,
  frames: ReadonlyMap<string, HTMLCanvasElement>,
  layout: string,
  bounds: string,
  manualSize: number | undefined,
) {
  const last = React.useRef<{ dragged: string; tiles: Map<string, Placed> } | null>(null);
  React.useLayoutEffect(() => {
    const root = ref.current;
    const view = root?.ownerDocument.defaultView;
    if (!root || !view || !bounds) return;
    const previous = last.current;
    const frame = root.closest<HTMLElement>('.sbh-window');
    const dragged = [
      frame?.clientWidth,
      frame?.clientHeight,
      frame?.style.getPropertyValue('--sbh-sidebar-width'),
      manualSize,
    ].join('/');
    const animate =
      !!previous?.tiles.size &&
      previous.dragged === dragged &&
      !view.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const shown = new Map<string, Pose>();
    for (const [key, placed] of previous?.tiles ?? []) {
      if (animate) shown.set(key, shownPose(placed));
      for (const animation of placed.move) animation.cancel();
    }

    const tiles = new Map<string, Placed>();
    for (const tile of root.querySelectorAll<HTMLElement>('[data-stage-key]')) {
      const { x, y, width, height } = tile.getBoundingClientRect();
      const pose = { x, y, width, height, textScale: Number(tile.style.getPropertyValue('--sbh-scale')) || 1 };
      const scroller = tile.closest<HTMLElement>('.sbh-participant-strip, .sbh-main-grid');
      tiles.set(tile.dataset.stageKey!, {
        tile,
        pose,
        from: pose,
        move: [],
        scroller,
        scrollLeft: scroller?.scrollLeft ?? 0,
        scrollTop: scroller?.scrollTop ?? 0,
      });
    }
    last.current = { dragged, tiles };
    const strip = root.querySelector<HTMLElement>('.sbh-participant-strip');
    strip?.removeAttribute('data-arriving');
    if (!animate) return;

    for (const [key, placed] of tiles) {
      const { tile, pose } = placed;
      if (!pose.width || !pose.height) continue;
      const from = shown.get(key);
      if (from && samePose(from, pose)) continue;
      if (!from) tile.animate({ opacity: [0, 1] }, { ...MOVE, id: 'sbh-join' });
      placed.from = from ?? shrunk(pose);
      placed.move = startMove(tile, pose, placed.from);
      if (strip?.contains(tile) && !isVisibleIn(strip, placed.from)) {
        strip.setAttribute('data-arriving', '');
        placed.move[0].addEventListener('finish', () => strip.removeAttribute('data-arriving'));
      }
    }
    const layer = leavingRef.current;
    for (const [key, placed] of previous.tiles) {
      const pose = shown.get(key)!;
      if (!layer || tiles.has(key) || !pose.width || !pose.height) continue;
      if (isVisibleIn(placed.scroller, pose)) fadeAway(layer, placed, pose, frames.get(key));
    }
  }, [ref, leavingRef, frames, layout, bounds, manualSize]);
}
