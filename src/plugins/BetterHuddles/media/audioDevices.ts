import type { AudioTransformDevice, AudioVideoFacade } from './chimeSdk.ts';
import { mediaDeviceError } from './mediaSession.ts';

export interface NoiseSuppressor {
  prepare: () => Promise<boolean>;
  wrap: (stream: MediaStream) => Promise<AudioTransformDevice | undefined>;
  stop: () => Promise<void>;
}

const NO_SUPPRESSOR: NoiseSuppressor = {
  prepare: async () => false,
  wrap: async () => undefined,
  stop: async () => {},
};

export interface AudioDeviceOptions {
  capture?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  noiseSuppression?: boolean;
  suppressor?: NoiseSuppressor;
}

export function createAudioDeviceControls(
  audioVideo: AudioVideoFacade,
  output: HTMLAudioElement,
  isStopped: () => boolean,
  options: AudioDeviceOptions = {},
) {
  const capture =
    options.capture ?? ((constraints: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(constraints));
  const suppressor = options.suppressor ?? NO_SUPPRESSOR;
  let noiseSuppression = options.noiseSuppression ?? true;
  let currentDeviceId = 'default';

  async function applyAudioInput(deviceId: string, suppress: boolean): Promise<void> {
    if (isStopped()) return;
    let stream: MediaStream | undefined;
    try {
      const useVoiceFocus = suppress && (await suppressor.prepare());
      if (isStopped()) return;
      stream = await capture({
        audio: {
          ...(deviceId === 'default' ? {} : { deviceId: { exact: deviceId } }),
          echoCancellation: true,
          // Disable browser NS when Voice Focus handles it to avoid double-processing.
          noiseSuppression: suppress && !useVoiceFocus,
          autoGainControl: true,
        },
        video: false,
      });
      if (isStopped()) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      // Chime (with WebAudio on, as we start it) mutes the destination stream of its audio
      // graph, never this source stream, and re-applies the mute itself when a device starts.
      // Disabling the source track here would leave the microphone silent after an unmute:
      // a device picked up mid-call while muted would never come back.
      const device = useVoiceFocus ? ((await suppressor.wrap(stream)) ?? stream) : stream;
      if (isStopped()) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      await audioVideo.startAudioInput(device);
      if (isStopped()) await audioVideo.stopAudioInput();
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      throw mediaDeviceError('microphone', error);
    }
  }

  return {
    async setAudioInput(deviceId: string) {
      await applyAudioInput(deviceId, noiseSuppression);
      currentDeviceId = deviceId;
    },
    async setNoiseSuppression(enabled: boolean) {
      await applyAudioInput(currentDeviceId, enabled);
      noiseSuppression = enabled;
    },
    async setAudioOutput(deviceId: string) {
      if (isStopped()) return;
      if (typeof output.setSinkId !== 'function') {
        if (deviceId === 'default') return;
        throw new Error('This browser uses the system speaker.');
      }
      const devices = await audioVideo.listAudioOutputDevices(true);
      if (isStopped()) return;
      if (deviceId !== 'default' && !devices.some((device) => device.deviceId === deviceId))
        throw new Error('This speaker is no longer connected.');
      await output.setSinkId(deviceId === 'default' ? '' : deviceId);
      await audioVideo.chooseAudioOutput(deviceId === 'default' ? null : deviceId);
    },
    stop: () => suppressor.stop(),
  };
}

/** Joins on the system speaker when the saved one can't be used. */
export async function restoreAudioOutput(
  setAudioOutput: (deviceId: string) => Promise<void>,
  deviceId: string,
  warn: (message: string) => void,
): Promise<void> {
  try {
    await setAudioOutput(deviceId);
  } catch (error) {
    warn(`couldn't use the saved speaker, using the system default: ${String(error)}`);
  }
}
