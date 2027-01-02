const MAX_FRAME_WIDTH = 960;
const KEEP_MS = 500;

/** What the stage remembers about its videos while tiles come, go and move around. */
export interface StageMedia {
  /** The last frame of a video that just went, by tile. */
  frames: Map<string, HTMLCanvasElement>;
  /** Cameras that have already faded in. */
  shown: Set<number>;
}

export function keepLastFrame(frames: StageMedia['frames'], key: string, video: HTMLVideoElement, mirrored: boolean) {
  if (video.readyState < 2 || !video.videoWidth) return;
  const canvas = video.ownerDocument.createElement('canvas');
  const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.className = mirrored ? 'sbh-video sbh-video--mirrored' : 'sbh-video';
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  frames.set(key, canvas);
  setTimeout(() => {
    if (frames.get(key) === canvas) frames.delete(key);
  }, KEEP_MS);
}

/** Calls back once the video has drawn something, or after a second if it never does. */
export function whenDrawn(video: HTMLVideoElement, done: () => void): () => void {
  const timer = setTimeout(done, 1000);
  const request = video.requestVideoFrameCallback?.(() => done());
  return () => {
    clearTimeout(timer);
    if (request !== undefined) video.cancelVideoFrameCallback(request);
  };
}
