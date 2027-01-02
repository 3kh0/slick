// Devices, the noise suppression switch, your saved effects and which background
// and effect you use, remembered between huddles.

import { DEFAULT_SHADER_SOURCE } from './media/shaderTemplates.ts';
import {
  BUILT_IN_EFFECTS,
  MAX_EFFECT_NAME,
  MAX_EFFECTS,
  uniqueEffectName,
  type BackgroundId,
  type SavedEffect,
} from './media/videoEffects.ts';

export interface CallPreferences {
  /** Your own effects, in the order you saved them. */
  effects: SavedEffect[];
  /** The effect your video uses: a built-in, one of `effects`, or null for none. */
  effectId: string | null;
  background: BackgroundId;
  videoInputId?: string;
  audioInputId?: string;
  audioOutputId?: string;
  /** The noise suppression the mic menu's switch turns back on. */
  noiseSuppressionOn?: 'voiceFocus' | 'browser';
}

const STORAGE_KEY = 'slick-better-huddles:preferences';
// Generous for hand-written GLSL, small enough that a corrupt value can't bloat the page.
export const MAX_SHADER_LENGTH = 20_000;
const MAX_ID_LENGTH = 256;

export const DEFAULT_PREFERENCES: CallPreferences = { effects: [], effectId: null, background: 'none' };

const isShortString = (value: unknown, max = MAX_ID_LENGTH): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;
const isShader = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= MAX_SHADER_LENGTH;

function parseEffects(value: unknown): SavedEffect[] {
  if (!Array.isArray(value)) return [];
  const effects: SavedEffect[] = [];
  for (const item of value) {
    if (effects.length >= MAX_EFFECTS) break;
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (!isShortString(record.id) || !isShader(record.source) || effects.some((effect) => effect.id === record.id))
      continue;
    const name = typeof record.name === 'string' ? record.name.slice(0, MAX_EFFECT_NAME) : '';
    effects.push({ id: record.id, name: uniqueEffectName(name, effects), source: record.source });
  }
  return effects;
}

/**
 * Reads saved preferences, dropping anything malformed. Before saved effects,
 * there was one `shaderSource`; unless it's still the default template, it
 * becomes your first saved effect.
 */
export function parsePreferences(saved: unknown): CallPreferences {
  const record = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const effects = parseEffects(record.effects);
  const legacy = record.shaderSource;
  if (
    !('effects' in record) &&
    isShader(legacy) &&
    legacy !== DEFAULT_SHADER_SOURCE &&
    !BUILT_IN_EFFECTS.some((effect) => effect.source === legacy)
  )
    effects.push({ id: 'fx-migrated', name: 'My effect', source: legacy });
  const effectId =
    isShortString(record.effectId) &&
    (effects.some((effect) => effect.id === record.effectId) ||
      BUILT_IN_EFFECTS.some((effect) => effect.id === record.effectId))
      ? record.effectId
      : null;
  const background = isShortString(record.background) ? record.background : 'none';
  const preferences: CallPreferences = { effects, effectId, background };
  for (const key of ['videoInputId', 'audioInputId', 'audioOutputId'] as const) {
    if (isShortString(record[key])) preferences[key] = record[key];
  }
  if (record.noiseSuppressionOn === 'voiceFocus' || record.noiseSuppressionOn === 'browser')
    preferences.noiseSuppressionOn = record.noiseSuppressionOn;
  return preferences;
}

export function loadPreferences(storage: Pick<Storage, 'getItem'>): CallPreferences {
  try {
    return parsePreferences(JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null'));
  } catch (error) {
    console.warn(
      `[slick] [Better Huddles] saved huddle preferences were unreadable, using defaults: ${(error as Error).message}`,
    );
    return DEFAULT_PREFERENCES;
  }
}

/** Build 175 kept noise suppression as an on/off switch here. Removes it, and says whether it was off. */
export function takeOldNoiseSuppressionOff(storage: Pick<Storage, 'getItem' | 'setItem'>): boolean {
  try {
    const saved: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
    if (!saved || typeof saved !== 'object' || !('noiseSuppression' in saved)) return false;
    const { noiseSuppression, ...rest } = saved as Record<string, unknown>;
    storage.setItem(STORAGE_KEY, JSON.stringify(rest));
    return noiseSuppression === false;
  } catch {
    return false;
  }
}

export function savePreferences(storage: Pick<Storage, 'setItem'>, preferences: CallPreferences): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch (error) {
    // Only costs remembering them for the next call; this call already uses them.
    console.warn(`[slick] [Better Huddles] couldn't save huddle preferences: ${(error as Error).message}`);
  }
}
