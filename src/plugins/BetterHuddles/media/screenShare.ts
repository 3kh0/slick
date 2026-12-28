import type { HuddleSettings } from '../meta.ts';
import type { AudioVideoFacade } from './chimeSdk.ts';

export type Limits = { videoWidth: number; videoHeight: number; videoFrameRate: number };
type Publisher = Pick<AudioVideoFacade, 'startContentShare' | 'stopContentShare'>;

export type ShareQuality = Pick<HuddleSettings, 'shareResolution' | 'shareFrameRate'>;

export function shareConstraints(limits: Limits, quality?: ShareQuality) {
  const height = quality?.shareResolution === '720' ? 720 : quality?.shareResolution === '1080' ? 1080 : Infinity;
  return {
    width: { max: Math.min(limits.videoWidth, (height * 16) / 9) },
    height: { max: Math.min(limits.videoHeight, height) },
    frameRate: { max: Math.min(quality?.shareFrameRate === '15' ? 15 : 30, limits.videoFrameRate) },
  };
}

export async function captureScreen(limits: Limits, audio: boolean, macPicker: boolean, quality?: ShareQuality) {
  const video = shareConstraints(limits, quality);
  const request = {
    video,
    audio,
    windowAudio: 'window',
    systemAudio: 'exclude',
    selfBrowserSurface: 'exclude',
  } as const;
  const stream = await navigator.mediaDevices.getDisplayMedia(request);
  const [track] = stream.getVideoTracks();
  // Chime reapplies meeting limits on publish. That can undo user limits or reopen the macOS picker.
  if (
    track &&
    (macPicker ||
      video.width.max < limits.videoWidth ||
      video.height.max < limits.videoHeight ||
      video.frameRate.max < limits.videoFrameRate)
  ) {
    const apply = track.applyConstraints.bind(track);
    track.applyConstraints = (constraints) => {
      const max = (value?: ConstrainULong | ConstrainDouble) => (typeof value === 'object' ? value.max : undefined);
      if (
        constraints &&
        Object.keys(constraints).every((k) => ['width', 'height', 'frameRate', 'resizeMode'].includes(k)) &&
        max(constraints.width) === limits.videoWidth &&
        max(constraints?.height) === limits.videoHeight &&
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
