import { whenDrawn, type StageMedia } from './stageMedia.ts';

const FADE: KeyframeAnimationOptions = { id: 'sbh-camera', duration: 200, easing: 'ease-out' };

/**
 * Fades a camera in over the photo, and its last frame out when it goes off. When a tile
 * moves to another part of the stage, its last frame covers the gap until the video restarts.
 */
export function useCameraFade(
  tileRef: React.RefObject<HTMLElement | null>,
  key: string,
  tileId: number | null,
  isCamera: boolean,
  { frames, shown }: StageMedia,
) {
  const frozenRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const tile = tileRef.current;
    const frozen = frozenRef.current;
    const view = tile?.ownerDocument.defaultView;
    if (!tile || !frozen || !view) return;
    const still = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = frames.get(key);
    frames.delete(key);
    frozen.replaceChildren();
    const video = tile.querySelector('video');
    if (tileId === null) {
      if (!frame || still) return;
      frozen.append(frame);
      const fade = frozen.animate({ opacity: [1, 0] }, { ...FADE, fill: 'forwards' });
      const clear = () => {
        frozen.replaceChildren();
        fade.cancel();
      };
      fade.addEventListener('finish', clear);
      return clear;
    }
    const arriving = isCamera && !shown.has(tileId);
    shown.add(tileId);
    if (arriving && !still) for (const element of [video, frozen]) element?.animate({ opacity: [0, 1] }, FADE);
    if (!frame || !video) return;
    frozen.append(frame);
    return whenDrawn(video, () => frozen.replaceChildren());
  }, [tileRef, key, tileId, isCamera, frames, shown]);
  return frozenRef;
}
