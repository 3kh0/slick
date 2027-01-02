import type { VideoTile } from '../media/mediaSession.ts';

const MAX_FRAME_WIDTH = 960;
const KEEP_MS = 500;
const RETURN_MS = 60_000;

/** What the stage remembers about its videos while tiles come, go and move around. */
export interface StageMedia {
  /** The last frame of a video that just went, by tile. */
  frames: Map<string, HTMLCanvasElement>;
  /** Cameras that have already faded in. */
  shown: Set<number>;
}

/** Whether a video is stuck on its last picture. Your own always plays. */
export const isStale = (tile: VideoTile, reconnecting: boolean) => !tile.isLocal && (reconnecting || !!tile.paused);

function lastFrame(video: HTMLVideoElement, maxWidth = Infinity) {
  if (video.readyState < 2 || !video.videoWidth) return;
  const canvas = video.ownerDocument.createElement('canvas');
  const scale = Math.min(1, maxWidth / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function keepLastFrame(frames: StageMedia['frames'], key: string, video: HTMLVideoElement, mirrored: boolean) {
  const canvas = lastFrame(video, MAX_FRAME_WIDTH);
  if (!canvas) return;
  canvas.className = mirrored ? 'sbh-video sbh-video--mirrored' : 'sbh-video';
  frames.set(key, canvas);
  setTimeout(() => {
    if (frames.get(key) === canvas) frames.delete(key);
  }, KEEP_MS);
}

/**
 * Covers a video with its last frame whenever its stream is swapped or taken away
 * for a while, until the next one draws. Returns a function that stops doing so.
 * `onEmpty` runs before the stream is taken away for good.
 */
export function coverGaps(video: HTMLVideoElement, returning: () => boolean, onEmpty: () => void): () => void {
  const view = video.ownerDocument.defaultView;
  const source = view && Object.getOwnPropertyDescriptor(view.HTMLMediaElement.prototype, 'srcObject');
  if (!source) return () => {};
  let cover: HTMLCanvasElement | undefined;
  let stopWaiting = () => {};
  const reveal = () => {
    const old = cover;
    cover = undefined;
    if (!old || view.matchMedia('(prefers-reduced-motion: reduce)').matches) return old?.remove();
    const fade = old.animate({ opacity: [1, 0] }, { duration: 200, easing: 'ease-out', fill: 'forwards' });
    fade.addEventListener('finish', () => old.remove());
  };
  Object.defineProperty(video, 'srcObject', {
    configurable: true,
    get: () => source.get!.call(video),
    set(stream: MediaStream | null) {
      // Chime empties the element before it says the camera went off.
      if (!stream && !returning()) onEmpty();
      if (!cover && (stream ? source.get!.call(video) : returning())) {
        cover = lastFrame(video);
        if (cover) {
          cover.className = video.className;
          Object.assign(cover.dataset, video.dataset, returning() && { stale: 'true' });
          cover.ariaHidden = 'true';
          video.after(cover);
        }
      }
      source.set!.call(video, stream);
      stopWaiting();
      if (stream && cover) stopWaiting = whenDrawn(video, reveal, RETURN_MS);
    },
  });
  return () => {
    stopWaiting();
    cover?.remove();
    delete (video as Partial<HTMLVideoElement>).srcObject;
  };
}

/** Calls back once the video has drawn something, or after `timeout` if it never does (much later for a paused one). */
export function whenDrawn(
  video: HTMLVideoElement,
  done: () => void,
  timeout = video.dataset.stale ? RETURN_MS : 1000,
): () => void {
  const timer = setTimeout(done, timeout);
  const request = video.requestVideoFrameCallback?.(() => done());
  return () => {
    clearTimeout(timer);
    if (request !== undefined) video.cancelVideoFrameCallback(request);
  };
}
