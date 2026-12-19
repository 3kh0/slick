import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CONFIG_MAX_AGE_MS,
  VOICE_FOCUS_CACHE_KEY,
  cachedVoiceFocusSupport,
  chooseModel,
  createVoiceFocus,
  freshConfig,
  micConstraints,
  parseNoiseSuppression,
  parseVoiceFocusCache,
  toggledNoiseSuppression,
  VoiceFocusUnavailable,
  type VoiceFocusDeps,
} from '../../media/voiceFocus.ts';

const UA = 'Chrome/140';
const SDK = '3.33.0';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const quietLogger = { info() {}, warn() {}, error() {}, debug() {}, setLogLevel() {}, getLogLevel: () => 0 };

function fakeTransformer({ supported = true, variant = 'c50', simd = true } = {}) {
  const calls = { isSupported: 0, configure: 0, create: [] as unknown[][] };
  const device = { chooseNewInnerDevice: async (stream: unknown) => ({ inner: stream }), stop: async () => {} };
  const Transformer = {
    isSupported: async () => (calls.isSupported++, supported),
    configure: async () => (calls.configure++, { supported: true, model: { variant, simd }, processor: 'p' }),
    create: async (...args: unknown[]) => {
      calls.create.push(args);
      return { isSupported: () => true, createTransformDevice: async () => device };
    },
    destroyVoiceFocus: async () => {},
  };
  return { calls, Transformer: Transformer as unknown as VoiceFocusDeps['Transformer'] };
}

describe('noise suppression setting', () => {
  it('defaults unknown values to Voice Focus', () => {
    assert.equal(parseNoiseSuppression('browser'), 'browser');
    assert.equal(parseNoiseSuppression('loud'), 'voiceFocus');
    assert.equal(parseNoiseSuppression(undefined), 'voiceFocus');
  });

  it('switches off, and back on to the last mode that was on', () => {
    assert.equal(toggledNoiseSuppression('voiceFocus'), 'off');
    assert.equal(toggledNoiseSuppression('browser', 'voiceFocus'), 'off');
    assert.equal(toggledNoiseSuppression('off', 'browser'), 'browser');
    assert.equal(toggledNoiseSuppression('off'), 'voiceFocus');
  });
});

describe('micConstraints', () => {
  it("uses the browser's noise suppression only on the browser path, and keeps echo cancellation", () => {
    assert.deepEqual(micConstraints('default', 'browser'), {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
    assert.deepEqual(micConstraints('mic-2', 'voiceFocus'), {
      deviceId: { exact: 'mic-2' },
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: true,
    });
    assert.equal(micConstraints('default', 'off').noiseSuppression, false);
  });
});

describe('chooseModel', () => {
  it('takes the lightest of the measured model, the core-count tier and c20', () => {
    assert.equal(chooseModel('c100', 16), 'c20');
    assert.equal(chooseModel('c100', 4), 'c10');
    assert.equal(chooseModel('c10', 16), 'c10');
    assert.equal(chooseModel(undefined, 6), 'c20');
  });

  it('stays light without a core count', () => {
    assert.equal(chooseModel(undefined, undefined), 'c10');
    assert.equal(chooseModel('c50', undefined), 'c20');
  });
});

describe('Voice Focus cache', () => {
  it('drops a cache from another browser or SDK version', () => {
    const raw = JSON.stringify({ userAgent: UA, sdkVersion: SDK, supported: false });
    assert.equal(parseVoiceFocusCache(raw, UA, SDK).supported, false);
    assert.equal(parseVoiceFocusCache(raw, 'Firefox', SDK).supported, undefined);
    assert.equal(parseVoiceFocusCache(raw, UA, '3.34.0').supported, undefined);
    assert.deepEqual(parseVoiceFocusCache('{nope', UA, SDK), { userAgent: UA, sdkVersion: SDK });
  });

  it('uses a measured config for a week', () => {
    const config = { supported: true } as never;
    const cache = { userAgent: UA, sdkVersion: SDK, config, configuredAt: 1000 };
    assert.equal(freshConfig(cache, 1000 + CONFIG_MAX_AGE_MS), config);
    assert.equal(freshConfig(cache, 1001 + CONFIG_MAX_AGE_MS), undefined);
  });

  it('tells the settings dialog when this browser was found unsupported', () => {
    const storage = memoryStorage({
      [VOICE_FOCUS_CACHE_KEY]: JSON.stringify({ userAgent: UA, sdkVersion: SDK, supported: false }),
    });
    assert.equal(cachedVoiceFocusSupport(storage, UA), false);
    assert.equal(cachedVoiceFocusSupport(storage, 'Other'), undefined);
    assert.equal(cachedVoiceFocusSupport(memoryStorage(), UA), undefined);
  });
});

describe('createVoiceFocus', () => {
  const deps = (Transformer: VoiceFocusDeps['Transformer'], storage = memoryStorage(), cores = 16) => ({
    Transformer,
    sdkVersion: SDK,
    logger: quietLogger as never,
    storage,
    userAgent: UA,
    cores,
    now: () => 5000,
  });

  it('checks support and measures once, then loads from the cache', async () => {
    const storage = memoryStorage();
    const first = fakeTransformer();
    await createVoiceFocus(deps(first.Transformer, storage)).ready();
    assert.deepEqual([first.calls.isSupported, first.calls.configure], [1, 1]);

    const second = fakeTransformer();
    const voiceFocus = createVoiceFocus(deps(second.Transformer, storage));
    await voiceFocus.ready();
    assert.deepEqual([second.calls.isSupported, second.calls.configure], [0, 0]);
    assert.equal(voiceFocus.isReady(), true);
  });

  it('asks for a lighter model than measured when the hardware calls for it', async () => {
    const { Transformer, calls } = fakeTransformer({ variant: 'c100' });
    await createVoiceFocus(deps(Transformer)).ready();
    assert.deepEqual(calls.create[0][0], { variant: 'c20' });
  });

  it('uses the measured config as is when it is already light enough', async () => {
    const { Transformer, calls } = fakeTransformer({ variant: 'c10' });
    await createVoiceFocus(deps(Transformer)).ready();
    assert.deepEqual(calls.create[0][0], {});
    assert.equal((calls.create[0][2] as { model: { variant: string } }).model.variant, 'c10');
  });

  it('remembers an unsupported browser and rejects without loading anything', async () => {
    const storage = memoryStorage();
    const { Transformer, calls } = fakeTransformer({ supported: false });
    await assert.rejects(createVoiceFocus(deps(Transformer, storage)).ready(), (error: unknown) => {
      return error instanceof VoiceFocusUnavailable && error.reason === 'unsupported';
    });
    assert.equal(calls.configure, 0);
    assert.equal(cachedVoiceFocusSupport(storage, UA), false);
  });

  it('treats a device without SIMD as unsupported, like Slack', async () => {
    const { Transformer } = fakeTransformer({ simd: false });
    await assert.rejects(createVoiceFocus(deps(Transformer)).ready(), { reason: 'unsupported' });
  });

  it('wraps each microphone stream in a device sharing one model', async () => {
    const { Transformer, calls } = fakeTransformer();
    const voiceFocus = createVoiceFocus(deps(Transformer));
    const stream = { id: 's1' } as unknown as MediaStream;
    assert.deepEqual(await voiceFocus.device(stream), { inner: stream });
    await voiceFocus.device(stream);
    assert.equal(calls.create.length, 1);
  });
});
