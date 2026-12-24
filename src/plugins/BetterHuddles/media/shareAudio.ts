import type { PluginChannel } from '../../../app/bridge.ts';
import { captureScreen, type Limits } from './screenShare.ts';

type Generator = MediaStreamTrack & { writable: WritableStream<AudioData> };

function nativeAudio(
  main: PluginChannel,
  key: string,
  sampleRate: number,
  signal: AbortSignal,
  notify: (text: string) => void,
) {
  const { MediaStreamTrackGenerator } = window as unknown as {
    MediaStreamTrackGenerator: new (options: { kind: 'audio' }) => Generator;
  };
  const track = new MediaStreamTrackGenerator({ kind: 'audio' });
  const writer = track.writable.getWriter();
  let samples = 0;
  const waiting = setTimeout(() => {
    if (!samples && !signal.aborted) notify('No audio received from the selected source. Video sharing is still on.');
  }, 5000);
  const off = main.on('shareAudio:' + key, (data) => {
    if (!(data instanceof Uint8Array) || !data.length || data.length % 4 || signal.aborted) return;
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
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(waiting);
      off();
      track.stop();
      void writer.close().catch(() => {});
    },
    { once: true },
  );
  return track;
}

export type ShareSource = 'window' | 'screen';
export type Capture = (limits: Limits, signal: AbortSignal) => Promise<MediaStream>;

export async function shareDisplay(
  limits: Limits,
  signal: AbortSignal,
  main: PluginChannel | undefined,
  audio: boolean,
  notify: (message: string) => void,
  source: (kind: ShareSource) => void,
) {
  const macPicker = !!main && navigator.platform.startsWith('Mac');
  const key = crypto.randomUUID();
  const watching = macPicker && (await main.call<boolean>('watchShare', key).catch(() => false));
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    if (watching) void main.call('stopShare', key).catch(() => {});
  };
  if (signal.aborted) {
    release();
    throw new DOMException('Cancelled', 'AbortError');
  }
  signal.addEventListener('abort', release, { once: true });
  const stream = await captureScreen(limits, audio && !macPicker, macPicker);
  const video = stream.getVideoTracks()[0];
  if (!video || signal.aborted) {
    stream.getTracks().forEach((t) => t.stop());
    throw new DOMException('Cancelled', 'AbortError');
  }
  video.addEventListener('ended', release, { once: true, signal });
  source(video.getSettings().displaySurface === 'monitor' ? 'screen' : 'window');
  if (!audio || macPicker)
    for (const track of stream.getAudioTracks()) {
      stream.removeTrack(track);
      track.stop();
    }
  try {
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
  if (video.readyState === 'ended') {
    stream.getTracks().forEach((track) => track.stop());
    throw new DOMException('Sharing stopped', 'AbortError');
  }
  if (audio && !signal.aborted && !stream.getAudioTracks().length)
    notify('Sharing video only. Audio is unavailable for this selection.');
  return stream;
}
