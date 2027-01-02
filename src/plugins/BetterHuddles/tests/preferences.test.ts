import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SHADER_SOURCE } from '../media/shaderTemplates.ts';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  MAX_SHADER_LENGTH,
  parsePreferences,
  savePreferences,
  takeOldNoiseSuppressionOff,
} from '../preferences.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('call preferences', () => {
  it('remembers microphone and speaker independently and rejects invalid device ids', () => {
    const storage = memoryStorage();
    const preferences = { ...DEFAULT_PREFERENCES, audioInputId: 'macbook', audioOutputId: 'earbuds' };
    savePreferences(storage, preferences);
    assert.deepEqual(loadPreferences(storage), preferences);
    assert.deepEqual(parsePreferences({ audioInputId: {}, audioOutputId: 'x'.repeat(257) }), DEFAULT_PREFERENCES);
  });
  it('remembers which noise suppression the switch turns back on', () => {
    assert.equal(parsePreferences({ noiseSuppressionOn: 'browser' }).noiseSuppressionOn, 'browser');
    assert.equal(parsePreferences({ noiseSuppressionOn: 'off' }).noiseSuppressionOn, undefined);
  });
  it('round-trips your effects and video choices through storage', () => {
    const storage = memoryStorage();
    const preferences = {
      effects: [{ id: 'fx-1', name: 'Retro', source: 'my shader' }],
      effectId: 'fx-1',
      background: 'blur',
      videoInputId: 'cam-2',
    };
    savePreferences(storage, preferences);
    assert.deepEqual(loadPreferences(storage), preferences);
  });

  it('turns an edited single shader from before saved effects into your first effect', () => {
    assert.deepEqual(parsePreferences({ shaderSource: 'my shader' }), {
      ...DEFAULT_PREFERENCES,
      effects: [{ id: 'fx-migrated', name: 'My effect', source: 'my shader' }],
    });
    assert.deepEqual(parsePreferences({ shaderSource: DEFAULT_SHADER_SOURCE }), DEFAULT_PREFERENCES);
    assert.deepEqual(parsePreferences({ shaderSource: '   ' }), DEFAULT_PREFERENCES);
    assert.deepEqual(parsePreferences({ shaderSource: 'x'.repeat(MAX_SHADER_LENGTH + 1) }), DEFAULT_PREFERENCES);
    // Only once: after that, effects are saved and the old key is gone.
    assert.deepEqual(parsePreferences({ shaderSource: 'my shader', effects: [] }).effects, []);
  });

  it('drops malformed effects, duplicate ids and names, and choices that point nowhere', () => {
    const parsed = parsePreferences({
      effects: [
        { id: 'a', name: 'Same', source: 'x' },
        { id: 'a', name: 'Dup id', source: 'y' },
        { id: 'b', name: 'Same', source: 'z' },
        { id: 'c', name: 'Empty', source: '  ' },
        'nonsense',
      ],
      effectId: 'gone',
      background: 42,
    });
    assert.deepEqual(
      parsed.effects.map((effect) => [effect.id, effect.name]),
      [
        ['a', 'Same'],
        ['b', 'Same 2'],
      ],
    );
    assert.equal(parsed.effectId, null);
    assert.equal(parsed.background, 'none');
    assert.equal(parsePreferences({ effectId: 'builtin:pixel-plasma' }).effectId, 'builtin:pixel-plasma');
  });

  it('starts from the defaults when nothing (or garbage) is saved', () => {
    assert.deepEqual(loadPreferences(memoryStorage()), DEFAULT_PREFERENCES);
    assert.deepEqual(
      loadPreferences(memoryStorage({ 'slick-better-huddles:preferences': '{nope' })),
      DEFAULT_PREFERENCES,
    );
  });

  it("carries over Build 175's noise suppression switch once, then forgets it", () => {
    const key = 'slick-better-huddles:preferences';
    const off = memoryStorage({ [key]: JSON.stringify({ audioInputId: 'mic', noiseSuppression: false }) });
    assert.equal(takeOldNoiseSuppressionOff(off), true);
    assert.deepEqual(JSON.parse(off.getItem(key) ?? ''), { audioInputId: 'mic' });
    assert.equal(takeOldNoiseSuppressionOff(off), false);
    const on = memoryStorage({ [key]: JSON.stringify({ noiseSuppression: true }) });
    assert.equal(takeOldNoiseSuppressionOff(on), false);
    assert.deepEqual(JSON.parse(on.getItem(key) ?? ''), {});
    assert.equal(takeOldNoiseSuppressionOff(memoryStorage()), false);
    assert.equal(takeOldNoiseSuppressionOff(memoryStorage({ [key]: '{nope' })), false);
  });

  it('a storage that refuses writes only warns', () => {
    const full = {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    assert.doesNotThrow(() => savePreferences(full, DEFAULT_PREFERENCES));
  });
});
