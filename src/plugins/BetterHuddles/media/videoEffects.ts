// What your video is made of: a camera, a background (none, blur, a preset
// or an upload) and an effect (a built-in shader or one you saved). Pure, so the
// choices and their rules are testable; videoPipeline.ts draws them.

import { usesCamera } from './shaderSource.ts';
import { SHADER_TEMPLATES } from './shaderTemplates.ts';

export interface SavedEffect {
  id: string;
  name: string;
  source: string;
}

/** An effect you can pick: a built-in (`builtin:<template id>`) or one of yours. */
export interface EffectChoice extends SavedEffect {
  builtIn: boolean;
  /** Reads the camera, so the background applies to it. */
  camera: boolean;
}

/** `none`, `blur`, a built-in preset or an uploaded image id. */
export type BackgroundId = string;

export interface BackgroundImage {
  id: string;
  /** The full image, either a data URL or a Slack CDN URL. */
  url: string;
}

export const MAX_EFFECTS = 30;
export const MAX_EFFECT_NAME = 60;
export const MAX_BACKGROUND_IMAGES = 12;
const BUILT_IN_PREFIX = 'builtin:';

export const BUILT_IN_EFFECTS: readonly EffectChoice[] = SHADER_TEMPLATES.filter(
  (template) => template.id !== 'blank',
).map((template) => ({
  id: `${BUILT_IN_PREFIX}${template.id}`,
  name: template.name,
  source: template.source,
  builtIn: true,
  camera: template.camera,
}));

export const isBuiltInEffect = (id: string) => id.startsWith(BUILT_IN_PREFIX);

/** The effect menu: built-ins, then yours. */
export function effectChoices(saved: readonly SavedEffect[]): EffectChoice[] {
  return [
    ...BUILT_IN_EFFECTS,
    ...saved.map((effect) => ({ ...effect, builtIn: false, camera: usesCamera(effect.source) })),
  ];
}

export function findEffect(saved: readonly SavedEffect[], id: string | null): EffectChoice | null {
  if (!id) return null;
  return effectChoices(saved).find((effect) => effect.id === id) ?? null;
}

/** Backgrounds apply to the camera, so an effect that draws its own picture has no use for one. */
export function backgroundApplies(effect: Pick<EffectChoice, 'camera'> | null): boolean {
  return !effect || effect.camera;
}

/** `name`, or `name 2`, `name 3`… so no two of your effects share one. */
export function uniqueEffectName(name: string, saved: readonly SavedEffect[], exceptId?: string): string {
  const base = name.trim().slice(0, MAX_EFFECT_NAME) || 'My effect';
  const taken = new Set(saved.filter((effect) => effect.id !== exceptId).map((effect) => effect.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, MAX_EFFECT_NAME - String(n).length - 1)} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function newEffectId(random: () => number = Math.random): string {
  return `fx-${Date.now().toString(36)}-${Math.floor(random() * 36 ** 6).toString(36)}`;
}

/** Saves an effect under a new id, its name made unique; throws when you already have the most allowed. */
export function addEffect(
  saved: readonly SavedEffect[],
  name: string,
  source: string,
  id = newEffectId(),
): { effects: SavedEffect[]; effect: SavedEffect } {
  if (saved.length >= MAX_EFFECTS) throw new Error(`You can keep up to ${MAX_EFFECTS} effects. Delete one first.`);
  const effect = { id, name: uniqueEffectName(name, saved), source };
  return { effects: [...saved, effect], effect };
}

/** Changes one of your effects' name and code in place. */
export function updateEffect(saved: readonly SavedEffect[], id: string, name: string, source: string): SavedEffect[] {
  return saved.map((effect) =>
    effect.id === id ? { ...effect, name: uniqueEffectName(name, saved, id), source } : effect,
  );
}

export function deleteEffect(saved: readonly SavedEffect[], id: string): SavedEffect[] {
  return saved.filter((effect) => effect.id !== id);
}

/** The background to use: a missing image, or one an effect would ignore, falls back to none. */
export function resolveBackground(
  background: BackgroundId,
  images: readonly BackgroundImage[],
  effect: EffectChoice | null,
): BackgroundPlan {
  if (!backgroundApplies(effect)) return { kind: 'none' };
  if (background === 'blur') return { kind: 'blur' };
  const image = images.find((candidate) => candidate.id === background);
  return image ? { kind: 'image', id: image.id, url: image.url } : { kind: 'none' };
}

export type BackgroundPlan = { kind: 'none' } | { kind: 'blur' } | { kind: 'image'; id: string; url: string };

/** Everything that decides what your video looks like. */
export interface VideoPlan {
  /** A camera's deviceId, or 'default'. */
  deviceId: string;
  background: BackgroundPlan;
  /** The effect's shader, or null for none. */
  effect: { id: string; source: string } | null;
  /** Whether the camera is opened at all; false for effects that draw their own picture. */
  camera: boolean;
}

export interface VideoChoices {
  videoInputId?: string;
  background: BackgroundId;
  effectId: string | null;
  effects: readonly SavedEffect[];
}

export function videoPlan(choices: VideoChoices, images: readonly BackgroundImage[]): VideoPlan {
  const effect = findEffect(choices.effects, choices.effectId);
  return {
    deviceId: choices.videoInputId || 'default',
    background: resolveBackground(choices.background, images, effect),
    effect: effect && { id: effect.id, source: effect.source },
    camera: backgroundApplies(effect),
  };
}

/** Plain camera video, nothing to draw: sent as the camera's own track. */
export const isPlainCamera = (plan: VideoPlan) => plan.camera && !plan.effect && plan.background.kind === 'none';

/** Identifies what a plan draws: equal keys, the same video. */
export function planKey(plan: VideoPlan): string {
  const background = plan.background.kind === 'image' ? `image:${plan.background.id}` : plan.background.kind;
  return JSON.stringify([plan.camera ? plan.deviceId : null, background, plan.effect?.source ?? null]);
}

export const samePlan = (a: VideoPlan, b: VideoPlan) => planKey(a) === planKey(b);

export interface VideoInputChoice {
  deviceId: string;
  label: string;
}

/** Cameras the browser lists; unnamed ones get a number. "System default" only when there's none to name. */
export function videoInputChoices(devices: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[]): VideoInputChoice[] {
  const cameras = devices.filter((device) => device.kind === 'videoinput' && device.deviceId);
  if (!cameras.length) return [{ deviceId: 'default', label: 'System default' }];
  return cameras.map((device, index) => ({ deviceId: device.deviceId, label: device.label || `Camera ${index + 1}` }));
}

/** The saved camera while it's connected, otherwise the first one listed. */
export function selectedVideoInput(choices: VideoInputChoice[], saved: string | undefined): string {
  return saved && choices.some((choice) => choice.deviceId === saved) ? saved : (choices[0]?.deviceId ?? 'default');
}
