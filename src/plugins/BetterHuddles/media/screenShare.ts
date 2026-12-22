import type { AudioVideoFacade } from './chimeSdk.ts';

export type Limits = { videoWidth: number; videoHeight: number; videoFrameRate: number };
type Publisher = Pick<AudioVideoFacade, 'startContentShare' | 'stopContentShare'>;

export async function captureScreen(limits: Limits, audio: boolean, macPicker: boolean) {
  const width = { max: limits.videoWidth };
  const height = { max: limits.videoHeight };
  const frameRate = { max: Math.min(15, limits.videoFrameRate) };
  const request = {
    video: { width, height, frameRate },
    audio,
    windowAudio: 'window',
    systemAudio: 'exclude',
    selfBrowserSurface: 'exclude',
  } as const;
  const stream = await navigator.mediaDevices.getDisplayMedia(request);
  const [track] = stream.getVideoTracks();
  if (macPicker && track) {
    // Reconfiguring Electron's synthetic macOS source presents a second picker. Chime repeats these limits on publish.
    const apply = track.applyConstraints.bind(track);
    track.applyConstraints = (constraints) => {
      const max = (value?: ConstrainULong | ConstrainDouble) => (typeof value === 'object' ? value.max : undefined);
      if (
        constraints &&
        Object.keys(constraints).every((k) => ['width', 'height', 'frameRate', 'resizeMode'].includes(k)) &&
        max(constraints.width) === width.max &&
        max(constraints?.height) === height.max &&
        max(constraints?.frameRate) === limits.videoFrameRate
      )
        return Promise.resolve();
      return apply(constraints);
    };
  }
  return stream;
}

export function screenShare(
  publisher: Publisher,
  capture: (signal: AbortSignal) => Promise<MediaStream>,
  ended: () => void,
) {
  let pending: Promise<void> | undefined;
  let active: MediaStream | undefined;
  let closed = false;
  let session: AbortController | undefined;

  function release() {
    session?.abort();
    session = undefined;
    const stream = active;
    active = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
  }

  async function start() {
    const controller = new AbortController();
    session = controller;
    const stream = await capture(controller.signal).catch((error) => {
      release();
      throw error;
    });
    if (closed || controller.signal.aborted) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    active = stream;
    try {
      await publisher.startContentShare(stream);
    } catch (error) {
      release();
      throw error;
    }
  }
  function stop() {
    if (!active) return release();
    release();
    publisher.stopContentShare();
  }
  return {
    async set(enabled: boolean) {
      if (closed) return;
      if (!enabled) return stop();
      if (pending) return pending;
      if (active) return;
      pending = start().finally(() => {
        pending = undefined;
      });
      return pending;
    },
    didStop() {
      if (!active) return;
      release();
      ended();
    },
    close() {
      closed = true;
      stop();
    },
  };
}
