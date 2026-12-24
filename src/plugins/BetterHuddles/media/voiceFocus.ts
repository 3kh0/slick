// Amazon Voice Focus, the noise suppression Slack's own huddles use, set up the
// way Slack's VoiceFocusManager does it: a support check and a measured config
// cached in localStorage, a model no heavier than the hardware can carry, and
// Chime's built-in AGC instead of Voice Focus's. Its model and workers load from
// static.sdkassets.chime.aws, like stock Slack's.

import type ChimeLogger from 'amazon-chime-sdk-js/build/logger/Logger.js';
import type VoiceFocusConfig from 'amazon-chime-sdk-js/build/voicefocus/VoiceFocusConfig.js';
import type VoiceFocusTransformDevice from 'amazon-chime-sdk-js/build/voicefocus/VoiceFocusTransformDevice.js';
import type { VoiceFocusDeviceTransformer } from './chimeSdk.ts';

/** The setting: which noise suppression to use. */
export type NoiseSuppression = 'voiceFocus' | 'browser' | 'off';
export const NOISE_SUPPRESSION: readonly NoiseSuppression[] = ['voiceFocus', 'browser', 'off'];

/** What the microphone is actually running through right now. */
export interface AudioProcessing {
  active: NoiseSuppression;
  /** Why Voice Focus was wanted but isn't running. */
  fallback: '' | 'unsupported' | 'failed';
}

export const NO_AUDIO_PROCESSING: AudioProcessing = { active: 'off', fallback: '' };

export function parseNoiseSuppression(value: unknown): NoiseSuppression {
  return NOISE_SUPPRESSION.includes(value as NoiseSuppression) ? (value as NoiseSuppression) : 'voiceFocus';
}

/** The menu's on/off switch: off, or back to the last mode that wasn't off. */
export function toggledNoiseSuppression(current: NoiseSuppression, lastOn?: NoiseSuppression): NoiseSuppression {
  if (current !== 'off') return 'off';
  return lastOn && lastOn !== 'off' ? lastOn : 'voiceFocus';
}

/** Microphone constraints: Chromium's own noise suppression only on the browser path; Voice Focus needs the raw signal. */
export function micConstraints(
  deviceId: string,
  processing: NoiseSuppression,
  autoGainControl = true,
): MediaTrackConstraints {
  return {
    ...(deviceId === 'default' ? {} : { deviceId: { exact: deviceId } }),
    echoCancellation: true,
    noiseSuppression: processing === 'browser',
    autoGainControl,
  };
}

export type ModelVariant = 'c10' | 'c20' | 'c50' | 'c100';
const MODEL_WEIGHT: Record<ModelVariant, number> = { c10: 1, c20: 2, c50: 3, c100: 4 };
const lighter = (a: ModelVariant, b: ModelVariant) => (MODEL_WEIGHT[a] <= MODEL_WEIGHT[b] ? a : b);

/** Slack's core-count tiers. */
export function hardwareModel(cores: number): ModelVariant {
  if (cores <= 4) return 'c10';
  if (cores <= 6) return 'c20';
  if (cores <= 8) return 'c50';
  return 'c100';
}

/** The lightest of the measured model, the hardware tier and c20, which is as high as Slack goes when a call starts. */
export function chooseModel(measured: ModelVariant | undefined, cores: number | undefined): ModelVariant {
  if (!cores) return measured ? lighter(measured, 'c20') : 'c10';
  return lighter(lighter(hardwareModel(cores), measured ?? 'c100'), 'c20');
}

export const VOICE_FOCUS_CACHE_KEY = 'slick-better-huddles:voice-focus';
// Slack re-measures a week-old config.
export const CONFIG_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface VoiceFocusCache {
  userAgent: string;
  sdkVersion: string;
  supported?: boolean;
  config?: VoiceFocusConfig;
  configuredAt?: number;
}

/** The saved cache, or an empty one when it's unreadable or from another browser or SDK version. */
export function parseVoiceFocusCache(raw: string | null, userAgent: string, sdkVersion: string): VoiceFocusCache {
  const empty: VoiceFocusCache = { userAgent, sdkVersion };
  try {
    const saved = JSON.parse(raw ?? 'null') as Partial<VoiceFocusCache> | null;
    if (!saved || saved.userAgent !== userAgent || saved.sdkVersion !== sdkVersion) return empty;
    return {
      ...empty,
      ...(typeof saved.supported === 'boolean' ? { supported: saved.supported } : {}),
      ...(saved.config && typeof saved.configuredAt === 'number'
        ? { config: saved.config, configuredAt: saved.configuredAt }
        : {}),
    };
  } catch {
    return empty;
  }
}

/** A cached config that's still young enough to use, and usable at all. */
export function freshConfig(cache: VoiceFocusCache, now: number): VoiceFocusConfig | undefined {
  const { config, configuredAt = 0 } = cache;
  if (!config || now - configuredAt > CONFIG_MAX_AGE_MS) return undefined;
  return config;
}

/** False when an earlier check found this browser can't run Voice Focus; undefined when nobody has checked. */
export function cachedVoiceFocusSupport(storage: Pick<Storage, 'getItem'>, userAgent: string): boolean | undefined {
  try {
    const saved = JSON.parse(storage.getItem(VOICE_FOCUS_CACHE_KEY) ?? 'null') as Partial<VoiceFocusCache> | null;
    return saved?.userAgent === userAgent && typeof saved.supported === 'boolean' ? saved.supported : undefined;
  } catch {
    return undefined;
  }
}

export class VoiceFocusUnavailable extends Error {
  readonly reason: 'unsupported' | 'failed';
  constructor(reason: 'unsupported' | 'failed', message: string) {
    super(message);
    this.reason = reason;
  }
}

export interface VoiceFocusDeps {
  Transformer: typeof VoiceFocusDeviceTransformer;
  sdkVersion: string;
  logger: ChimeLogger;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  userAgent?: string;
  cores?: number;
  now?: () => number;
}

export interface VoiceFocus {
  /** Loads Voice Focus once; rejects with VoiceFocusUnavailable. */
  ready: () => Promise<void>;
  /** Settled and usable, so a device can be had without waiting. */
  isReady: () => boolean;
  /** Voice Focus wrapped around a microphone stream, sharing one model. */
  device: (stream: MediaStream) => Promise<VoiceFocusTransformDevice>;
  destroy: () => Promise<void>;
}

export function createVoiceFocus({
  Transformer,
  sdkVersion,
  logger,
  storage = localStorage,
  userAgent = navigator.userAgent,
  cores = navigator.hardwareConcurrency,
  now = Date.now,
}: VoiceFocusDeps): VoiceFocus {
  let loading: Promise<{ transformer: VoiceFocusDeviceTransformer; base: VoiceFocusTransformDevice }> | null = null;
  let loaded: { transformer: VoiceFocusDeviceTransformer; base: VoiceFocusTransformDevice } | null = null;
  let destroyed = false;

  const cache = () => parseVoiceFocusCache(storage.getItem(VOICE_FOCUS_CACHE_KEY), userAgent, sdkVersion);
  const save = (next: VoiceFocusCache) => {
    try {
      storage.setItem(VOICE_FOCUS_CACHE_KEY, JSON.stringify(next));
    } catch (error) {
      logger.warn(`Couldn't save the Voice Focus cache: ${(error as Error).message}`);
    }
  };

  async function load() {
    let saved = cache();
    if (saved.supported === undefined) {
      saved = { ...saved, supported: await Transformer.isSupported(undefined, { logger }) };
      save(saved);
    }
    if (!saved.supported) throw new VoiceFocusUnavailable('unsupported', 'Voice Focus is not supported here');
    let config = freshConfig(saved, now());
    if (!config) {
      config = await Transformer.configure({}, { logger });
      // Without SIMD Slack doesn't expect the device to keep up.
      if (config.supported && config.model.simd) save({ ...cache(), config, configuredAt: now() });
    }
    if (!config.supported || !config.model.simd) {
      save({ ...cache(), supported: false });
      throw new VoiceFocusUnavailable(
        'unsupported',
        `Voice Focus can't run well here (${config.supported ? 'no SIMD' : config.reason})`,
      );
    }
    const measured = config.model.variant;
    const variant = chooseModel(measured, cores);
    logger.info(`Voice Focus model ${variant} (measured ${measured}, ${cores || '?'} cores)`);
    const transformer =
      variant === measured
        ? await Transformer.create({}, { logger }, config)
        : await Transformer.create({ variant }, { logger });
    if (!transformer.isSupported()) throw new VoiceFocusUnavailable('failed', "Voice Focus couldn't start");
    // Each microphone stream gets its own device from this one, via chooseNewInnerDevice.
    const base = await transformer.createTransformDevice('', {
      agc: { useVoiceFocusAGC: false, useBuiltInAGC: true },
    });
    if (!base) throw new VoiceFocusUnavailable('failed', "Voice Focus couldn't create its audio device");
    return { transformer, base };
  }

  const ready = async () => {
    if (destroyed) throw new VoiceFocusUnavailable('failed', 'The call ended');
    loading ??= load().then(
      (result) => {
        loaded = result;
        if (destroyed) void release(result);
        return result;
      },
      (error: unknown) => {
        // A failed download can be retried later; an unsupported browser can't.
        if (!(error instanceof VoiceFocusUnavailable && error.reason === 'unsupported')) loading = null;
        throw error instanceof VoiceFocusUnavailable
          ? error
          : new VoiceFocusUnavailable('failed', `Voice Focus couldn't start: ${(error as Error).message}`);
      },
    );
    await loading;
  };

  async function release({
    transformer,
    base,
  }: {
    transformer: VoiceFocusDeviceTransformer;
    base: VoiceFocusTransformDevice;
  }) {
    try {
      await base.stop();
      await Transformer.destroyVoiceFocus(transformer);
    } catch (error) {
      logger.warn(`Stopping Voice Focus failed: ${(error as Error).message}`);
    }
  }

  return {
    ready,
    isReady: () => !!loaded && !destroyed,
    async device(stream) {
      await ready();
      return loaded!.base.chooseNewInnerDevice(stream);
    },
    async destroy() {
      destroyed = true;
      if (loaded) await release(loaded);
    },
  };
}
