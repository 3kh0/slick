import type { MediaSessionOptions } from './mediaSession.ts';
import { micConstraints } from './voiceFocus.ts';

export type Microphone = (constraints: MediaStreamConstraints) => Promise<MediaStream>;

export interface EarlyMicrophone {
  /** The stream opened early the first time, if it fits; otherwise opens a new one. */
  capture: Microphone;
  /** Turns the microphone off unless the call has already picked it up. */
  stop: () => void;
}

type EarlyOptions = Pick<MediaSessionOptions, 'audioInputId' | 'noiseSuppression' | 'autoGain' | 'signal'>;

/** The saved device if it's still connected, otherwise the system default. */
export function connectedDevice(devices: MediaDeviceInfo[], kind: MediaDeviceKind, id?: string): string {
  return id && devices.some((device) => device.kind === kind && device.deviceId === id) ? id : 'default';
}

const stopTracks = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());

/** Opens the microphone while Slack is still answering the join, for the call to pick up. */
export function openMicrophoneEarly(
  { audioInputId, noiseSuppression = 'voiceFocus', autoGain = true, signal }: EarlyOptions,
  devices: Pick<MediaDevices, 'enumerateDevices' | 'getUserMedia'> = navigator.mediaDevices,
): EarlyMicrophone {
  let taken = false;
  let stopped = false;
  // A call starts on browser processing while Voice Focus loads.
  const processing = noiseSuppression === 'voiceFocus' ? 'browser' : noiseSuppression;
  const ready = devices
    .enumerateDevices()
    .catch(() => [])
    .then((found): MediaStreamConstraints => {
      const id = connectedDevice(found, 'audioinput', audioInputId);
      return { audio: micConstraints(id, processing, autoGain), video: false };
    });
  const opening = ready.then((constraints) => {
    if (stopped) throw new DOMException('Left before the microphone opened', 'AbortError');
    return devices.getUserMedia(constraints);
  });
  opening.catch(() => {});

  const stop = () => {
    if (taken || stopped) return;
    stopped = true;
    opening.then(stopTracks, () => {});
  };
  signal?.addEventListener('abort', stop, { once: true });

  return {
    async capture(constraints) {
      if (taken || stopped) return devices.getUserMedia(constraints);
      taken = true;
      const fits = JSON.stringify(await ready) === JSON.stringify(constraints);
      if (!fits) {
        opening.then(stopTracks, () => {});
        return devices.getUserMedia(constraints);
      }
      const stream = await opening.catch((error: unknown) => {
        if ((error as Error).name === 'NotAllowedError') throw error;
        return null;
      });
      // The join preview may not have let go of it yet, or it was unplugged in between.
      if (!stream || stream.getAudioTracks().some((track) => track.readyState === 'ended'))
        return devices.getUserMedia(constraints);
      return stream;
    },
    stop,
  };
}
