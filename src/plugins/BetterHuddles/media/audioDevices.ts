import type { AudioVideoFacade } from './chimeSdk.ts';
import { mediaDeviceError } from './mediaSession.ts';
import {
  micConstraints,
  VoiceFocusUnavailable,
  type AudioProcessing,
  type NoiseSuppression,
  type VoiceFocus,
} from './voiceFocus.ts';

// Chime shares one Web Audio context across connecting and connected meetings.
let contextUsers = 0;
export function retainAudioContext(close: () => void) {
  contextUsers++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--contextUsers === 0) close();
  };
}

type Capture = (constraints: MediaStreamConstraints) => Promise<MediaStream>;

export interface AudioDeviceOptions {
  autoGain?: boolean;
  noiseSuppression?: NoiseSuppression;
  /** Null where Voice Focus can't be loaded at all. */
  voiceFocus?: VoiceFocus | null;
  onProcessing?: (processing: AudioProcessing) => void;
  deviceChanges?: EventTarget;
  onMicUnavailable?: (hint: string) => void;
  onMicSelected?: (deviceId: string) => void;
  log?: (level: 'info' | 'warn', message: string) => void;
  capture?: Capture;
}

const stopTracks = (stream: MediaStream | null | undefined) => {
  for (const track of stream?.getTracks() ?? []) track.stop();
};

/**
 * Microphone and speaker for a call. The microphone goes through Chime's Web
 * Audio graph, so mute lives on its output and survives every device swap.
 * Voice Focus never delays audio: the browser path starts first, and the mic is
 * swapped onto Voice Focus once it has loaded.
 */
export function createAudioDeviceControls(
  audioVideo: AudioVideoFacade,
  output: HTMLAudioElement,
  isStopped: () => boolean,
  {
    noiseSuppression = 'voiceFocus',
    autoGain = true,
    voiceFocus = null,
    onProcessing = () => {},
    deviceChanges,
    onMicUnavailable,
    onMicSelected,
    log = () => {},
    capture = (constraints) => navigator.mediaDevices.getUserMedia(constraints),
  }: AudioDeviceOptions = {},
) {
  let deviceId = 'default';
  let mode = noiseSuppression;
  let fallback: AudioProcessing['fallback'] = '';
  let processing: AudioProcessing | null = null;
  // Bumped by every device or mode change, so a slow Voice Focus swap can tell it's stale.
  let generation = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let current: MediaStream | null = null;
  let missing = false;
  const meter = createLevelMeter();

  const serially = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };

  const report = (active: NoiseSuppression) => {
    const next = { active, fallback: active === 'voiceFocus' || mode !== 'voiceFocus' ? '' : fallback } as const;
    if (next.active === processing?.active && next.fallback === processing.fallback) return;
    processing = next;
    onProcessing(processing);
  };

  async function open(processingFor: NoiseSuppression): Promise<MediaStream> {
    return capture({ audio: micConstraints(deviceId, processingFor, autoGain), video: false });
  }

  /** Hands Chime a new input; Chime stops the stream it replaces. */
  async function use(stream: MediaStream, device: Parameters<AudioVideoFacade['startAudioInput']>[0]) {
    if (isStopped()) {
      stopTracks(stream);
      return false;
    }
    try {
      await audioVideo.startAudioInput(device);
    } catch (error) {
      stopTracks(stream);
      throw error;
    }
    if (isStopped()) {
      stopTracks(stream);
      await audioVideo.stopAudioInput();
      return false;
    }
    current = stream;
    if (deviceChanges)
      stream.getAudioTracks()[0]?.addEventListener(
        'ended',
        () => {
          if (stream !== current || isStopped()) return;
          generation++;
          current = null;
          meter.setStream(null);
          unavailable('The microphone disconnected. Plug one in to talk.');
          retry();
        },
        { once: true },
      );
    meter.setStream(stream);
    return true;
  }

  async function startVoiceFocus(): Promise<boolean> {
    const stream = await open('voiceFocus');
    try {
      return await use(stream, await voiceFocus!.device(stream));
    } catch (error) {
      stopTracks(stream);
      throw error;
    }
  }

  function noteFallback(error: unknown) {
    fallback = error instanceof VoiceFocusUnavailable ? error.reason : 'failed';
    log('warn', `Voice Focus unavailable, using browser noise suppression: ${(error as Error).message}`);
    if (processing) report(processing.active);
  }

  /** Swaps onto Voice Focus once it has loaded, unless something changed meanwhile. */
  async function upgrade(forGeneration: number) {
    try {
      await voiceFocus!.ready();
    } catch (error) {
      if (forGeneration === generation) noteFallback(error);
      return;
    }
    await serially(async () => {
      if (forGeneration !== generation || isStopped()) return;
      try {
        if (await startVoiceFocus()) {
          log('info', 'microphone switched to Voice Focus');
          report('voiceFocus');
        }
      } catch (error) {
        noteFallback(error);
        // A swap that failed inside Chime may already have stopped the previous mic.
        const live = current?.getAudioTracks().some((track) => track.readyState === 'live');
        if (!live && !isStopped()) await usePlain('browser');
      }
    });
  }

  async function usePlain(plain: NoiseSuppression) {
    const stream = await open(plain);
    if (await use(stream, stream)) report(plain);
  }

  async function apply(): Promise<void> {
    const thisGeneration = ++generation;
    if (isStopped()) return;
    if (mode === 'voiceFocus' && voiceFocus?.isReady()) {
      try {
        if (await startVoiceFocus()) report('voiceFocus');
        return;
      } catch (error) {
        noteFallback(error);
      }
    }
    const wantsVoiceFocus = mode === 'voiceFocus';
    if (wantsVoiceFocus && !voiceFocus) fallback = 'unsupported';
    await usePlain(wantsVoiceFocus ? 'browser' : mode);
    if (wantsVoiceFocus && voiceFocus && !fallback) void upgrade(thisGeneration);
  }

  function unavailable(hint: string) {
    audioVideo.realtimeMuteLocalAudio();
    missing = true;
    onMicUnavailable?.(hint);
    deviceChanges?.addEventListener('devicechange', retry);
  }

  function retry() {
    void serially(async () => {
      if (!missing || isStopped()) return;
      // Cameras and speakers also fire devicechange, so keep listening if capture still fails.
      await select('default').catch(() => {});
    });
  }

  async function select(nextDeviceId: string) {
    if (isStopped()) return;
    const previous = deviceId;
    deviceId = nextDeviceId;
    if (fallback === 'failed') fallback = '';
    try {
      await apply();
    } catch (error) {
      deviceId = previous;
      throw mediaDeviceError('microphone', error);
    }
    if (isStopped()) return;
    if (missing) {
      missing = false;
      deviceChanges?.removeEventListener('devicechange', retry);
    }
    onMicSelected?.(deviceId);
  }

  return {
    async startMicrophone(id: string) {
      try {
        await select(id);
      } catch (error) {
        if (isStopped()) return;
        const hint = (error as Error).message;
        log('warn', `Joining without a microphone. ${hint}`);
        unavailable(hint);
      }
    },
    setAudioInput: (id: string) => serially(() => select(id)),
    async setAutoGain(enabled: boolean) {
      return serially(async () => {
        if (isStopped() || enabled === autoGain) return;
        await current
          ?.getAudioTracks()[0]
          ?.applyConstraints({ ...current.getAudioTracks()[0].getConstraints(), autoGainControl: enabled });
        autoGain = enabled;
      });
    },
    async setNoiseSuppression(next: NoiseSuppression) {
      return serially(async () => {
        if (isStopped() || next === mode) return;
        mode = next;
        if (next !== 'voiceFocus') fallback = '';
        if (!current) return;
        try {
          await apply();
        } catch (error) {
          throw mediaDeviceError('microphone', error);
        }
      });
    },
    /** Your microphone's level (0..1) before mute, so the menu can show it hears you. */
    watchInputLevel: meter.watch,
    async setAudioOutput(nextDeviceId: string) {
      if (isStopped()) return;
      if (typeof output.setSinkId !== 'function') {
        if (nextDeviceId === 'default') return;
        throw new Error('This browser uses the system speaker.');
      }
      const devices = await audioVideo.listAudioOutputDevices(true);
      if (isStopped()) return;
      if (nextDeviceId !== 'default' && !devices.some((device) => device.deviceId === nextDeviceId))
        throw new Error('This speaker is no longer connected.');
      await output.setSinkId(nextDeviceId === 'default' ? '' : nextDeviceId);
      await audioVideo.chooseAudioOutput(nextDeviceId === 'default' ? null : nextDeviceId);
    },
    async stop() {
      generation++;
      deviceChanges?.removeEventListener('devicechange', retry);
      meter.setStream(null);
      await voiceFocus?.destroy();
    },
  };
}

/** RMS of a block of samples as a 0..1 level, on a -60..0 dB scale. */
export function levelFromSamples(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db + 60) / 60));
}

const METER_INTERVAL_MS = 60;

/** Reads a stream's level only while someone is watching, with its own AudioContext. */
export function createLevelMeter() {
  let stream: MediaStream | null = null;
  const watchers = new Set<(level: number) => void>();
  let running: {
    context: AudioContext;
    analyser: AnalyserNode;
    source: MediaStreamAudioSourceNode | null;
    timer: ReturnType<typeof setInterval>;
  } | null = null;

  const connect = () => {
    if (!running) return;
    running.source?.disconnect();
    running.source = stream?.getAudioTracks().length ? running.context.createMediaStreamSource(stream) : null;
    running.source?.connect(running.analyser);
  };

  const start = () => {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    const samples = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      if (!running?.source) {
        for (const watcher of watchers) watcher(0);
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      const level = levelFromSamples(samples);
      for (const watcher of watchers) watcher(level);
    }, METER_INTERVAL_MS);
    running = { context, analyser, source: null, timer };
    connect();
    void context.resume().catch(() => {});
  };

  const halt = () => {
    if (!running) return;
    clearInterval(running.timer);
    running.source?.disconnect();
    void running.context.close().catch(() => {});
    running = null;
  };

  return {
    setStream(next: MediaStream | null) {
      stream = next;
      connect();
    },
    watch(onLevel: (level: number) => void): () => void {
      watchers.add(onLevel);
      if (!running) start();
      return () => {
        watchers.delete(onLevel);
        if (watchers.size === 0) halt();
      };
    },
  };
}

/** Plays a short two-note chime through a speaker, so you can tell which one it is. */
export async function playTestTone(sinkId: string): Promise<void> {
  const context = new AudioContext();
  const destination = context.createMediaStreamDestination();
  const gain = context.createGain();
  gain.connect(destination);
  const start = context.currentTime + 0.05;
  gain.gain.setValueAtTime(0.0001, start);
  for (const [index, frequency] of [660, 880].entries()) {
    const at = start + index * 0.22;
    const oscillator = context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    oscillator.start(at);
    oscillator.stop(at + 0.21);
  }
  const element = new Audio();
  element.srcObject = destination.stream;
  try {
    if (sinkId !== 'default' && typeof element.setSinkId === 'function') await element.setSinkId(sinkId);
    await context.resume();
    await element.play();
    await new Promise((resolve) => setTimeout(resolve, 700));
  } finally {
    element.pause();
    element.srcObject = null;
    await context.close().catch(() => {});
  }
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
