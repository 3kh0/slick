import type { PluginChannel } from '../../../app/bridge.ts';
import { captureScreen, type Limits, type ShareQuality } from './screenShare.ts';

type Generator = MediaStreamTrack & { writable: WritableStream<AudioData> };

export const SHARE_AUDIO_LOST = 'slick-share-audio-lost';

export function nativeAudio(
  main: PluginChannel,
  key: string,
  sampleRate: number,
  signal: AbortSignal,
  notify: (text: string) => void,
  standby = false,
) {
  const { MediaStreamTrackGenerator } = window as unknown as {
    MediaStreamTrackGenerator: new (options: { kind: 'audio' }) => Generator;
  };
  const track = new MediaStreamTrackGenerator({ kind: 'audio' });
  const writer = track.writable.getWriter();
  let samples = 0;
  let lost = false;
  const waiting = setTimeout(() => {
    if (!standby && !samples && track.enabled && !signal.aborted)
      notify('No audio received from the selected source. Video sharing is still on.');
  }, 5000);
  const off = main.on('shareAudio:' + key, (data) => {
    if (lost || !(data instanceof Uint8Array) || !data.length || data.length % 4 || signal.aborted) return;
    const when = Math.round((samples * 1e6) / sampleRate);
    samples += data.length / 4;
    if (!writer.desiredSize || writer.desiredSize < 0) return;
    const frame = new AudioData({
      format: 'f32',
      sampleRate,
      numberOfChannels: 1,
      numberOfFrames: data.length / 4,
      timestamp: when,
      data: new Uint8Array(data),
    });
    void writer
      .write(frame)
      .catch(() => {})
      .finally(() => frame.close());
  });
  const offEnd = main.on('shareAudioEnded:' + key, () => {
    if (signal.aborted || lost) return;
    lost = true;
    clearTimeout(waiting);
    // Chime ends the whole share when any published track ends.
    track.enabled = false;
    track.dispatchEvent(new Event(SHARE_AUDIO_LOST));
    notify('Screen audio stopped. Video sharing is still on.');
  });
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(waiting);
      off();
      offEnd();
      track.stop();
      void writer.close().catch(() => {});
    },
    { once: true },
  );
  return track;
}

export class ShareCancelled extends Error {}

export type ShareSource = 'window' | 'screen';
export type Capture = (limits: Limits, signal: AbortSignal) => Promise<MediaStream>;

export async function shareDisplay(
  limits: Limits,
  signal: AbortSignal,
  main: PluginChannel | undefined,
  audio: boolean,
  notify: (message: string) => void,
  source: (kind: ShareSource) => void,
  quality?: ShareQuality,
  anchor?: { frame: string; x: number; y: number },
) {
  const macPicker = !!main && navigator.platform.startsWith('Mac');
  const linux = !!main && navigator.platform.startsWith('Linux');
  const key = crypto.randomUUID();
  const watching = macPicker && (await main.call<boolean>('watchShare', key).catch(() => false));
  const custom =
    main &&
    !macPicker &&
    (await main.call<boolean>('prepareSharePicker', key, anchor?.frame ?? '', anchor?.x, anchor?.y, audio));
  let finished = false;
  const finish = (success = false) => {
    if (!custom || finished) return;
    finished = true;
    return main
      .call<{ source: ShareSource; sampleRate?: number } | 'cancelled' | undefined>('finishSharePicker', key, success)
      .catch(() => undefined);
  };
  let linuxStarted = false;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    void finish();
    if (linuxStarted) void main?.call('stopLinuxAudio', key).catch(() => {});
    if (custom && !linux) void main.call('stopWindowsShare', key).catch(() => {});
    if (watching) void main.call('stopShare', key).catch(() => {});
  };
  if (signal.aborted) {
    release();
    throw new DOMException('Cancelled', 'AbortError');
  }
  signal.addEventListener('abort', release, { once: true });
  let stream: MediaStream;
  try {
    stream = await captureScreen(limits, audio && !main, macPicker, quality);
  } catch (error) {
    if ((await finish()) === 'cancelled') throw new ShareCancelled();
    throw error;
  }
  const selection = await finish(true);
  const video = stream.getVideoTracks()[0];
  if (!video || signal.aborted) {
    stream.getTracks().forEach((t) => t.stop());
    throw new DOMException('Cancelled', 'AbortError');
  }
  video.addEventListener('ended', release, { once: true, signal });
  source(
    selection && selection !== 'cancelled'
      ? selection.source
      : video.getSettings().displaySurface === 'monitor'
        ? 'screen'
        : 'window',
  );
  if (!audio || main)
    for (const track of stream.getAudioTracks()) {
      stream.removeTrack(track);
      track.stop();
    }
  try {
    if (linux && !released) {
      // Chime negotiates audio once. Keep a disabled track ready for the live switch.
      linuxStarted = true;
      if ((await main.call<boolean>('startLinuxAudio', key)) && !released) {
        const track = nativeAudio(main, key, 48000, signal, notify, !audio);
        track.enabled = audio;
        stream.addTrack(track);
      }
    }
    if (custom && selection && selection !== 'cancelled' && selection.sampleRate)
      stream.addTrack(nativeAudio(main, key, selection.sampleRate, signal, notify));
    if (watching) {
      const result = await main.call<{ sampleRate?: number; source: ShareSource } | undefined>(
        'selectedShare',
        key,
        audio,
      );
      if (result && !signal.aborted) {
        source(result.source);
        if (result.sampleRate) stream.addTrack(nativeAudio(main, key, result.sampleRate, signal, notify));
      }
    }
  } catch {
    release();
  }
  if (signal.aborted || video.readyState === 'ended') {
    stream.getTracks().forEach((track) => track.stop());
    throw new DOMException('Sharing stopped', 'AbortError');
  }
  if (audio && !signal.aborted && !stream.getAudioTracks().length)
    notify('Sharing video only. Audio is unavailable for this selection.');
  return stream;
}
