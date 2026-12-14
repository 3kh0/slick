import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addEffect,
  backgroundApplies,
  BUILT_IN_EFFECTS,
  deleteEffect,
  effectChoices,
  findEffect,
  isPlainCamera,
  MAX_EFFECTS,
  samePlan,
  selectedVideoInput,
  uniqueEffectName,
  updateEffect,
  videoInputChoices,
  videoPlan,
  type SavedEffect,
} from '../../media/videoEffects.ts';

const CAMERA_SHADER = 'void mainImage(out vec4 c, in vec2 p) { c = camera(p / iResolution.xy); }';
const DRAWN_SHADER = 'void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }';
const MINE: SavedEffect[] = [
  { id: 'fx-cam', name: 'Retro cam', source: CAMERA_SHADER },
  { id: 'fx-drawn', name: 'Stripes', source: DRAWN_SHADER },
];
const IMAGES = [{ id: 'bg-1', url: 'data:image/jpeg;base64,AA' }];

describe('effect list', () => {
  it('lists the built-ins (not the blank template), then yours, marking the ones that read the camera', () => {
    const choices = effectChoices(MINE);
    assert.ok(!choices.some((choice) => choice.id === 'builtin:blank'));
    assert.deepEqual(
      choices.slice(BUILT_IN_EFFECTS.length).map((choice) => [choice.id, choice.camera, choice.builtIn]),
      [
        ['fx-cam', true, false],
        ['fx-drawn', false, false],
      ],
    );
    assert.equal(findEffect(MINE, 'builtin:thermal-camera')?.camera, true);
    assert.equal(findEffect(MINE, 'missing'), null);
  });

  it('keeps names unique, case-insensitively, and never empty', () => {
    assert.equal(uniqueEffectName('retro CAM', MINE), 'retro CAM 2');
    assert.equal(uniqueEffectName('Retro cam', MINE, 'fx-cam'), 'Retro cam');
    assert.equal(uniqueEffectName('   ', []), 'My effect');
  });

  it('adds, updates and deletes your effects', () => {
    const { effects, effect } = addEffect(MINE, 'Stripes', 'src', 'fx-new');
    assert.deepEqual(effect, { id: 'fx-new', name: 'Stripes 2', source: 'src' });
    assert.equal(effects.length, 3);
    const renamed = updateEffect(effects, 'fx-new', 'Waves', 'src2');
    assert.deepEqual(renamed[2], { id: 'fx-new', name: 'Waves', source: 'src2' });
    assert.deepEqual(
      deleteEffect(renamed, 'fx-cam').map((saved) => saved.id),
      ['fx-drawn', 'fx-new'],
    );
  });

  it('refuses to keep more than the limit', () => {
    const full = Array.from({ length: MAX_EFFECTS }, (_unused, index) => ({
      id: `fx-${index}`,
      name: `Effect ${index}`,
      source: 'x',
    }));
    assert.throws(() => addEffect(full, 'One more', 'x'), /up to 30 effects/);
  });
});

describe('video plan', () => {
  const choices = { effects: MINE, background: 'blur', effectId: null, videoInputId: 'cam-2' };

  it('applies the background to the camera, with or without an effect that reads it', () => {
    assert.deepEqual(videoPlan(choices, IMAGES), {
      deviceId: 'cam-2',
      background: { kind: 'blur' },
      effect: null,
      camera: true,
    });
    const withEffect = videoPlan({ ...choices, effectId: 'fx-cam' }, IMAGES);
    assert.deepEqual(withEffect.background, { kind: 'blur' });
    assert.equal(withEffect.effect?.source, CAMERA_SHADER);
  });

  it('drops the background and the camera for an effect that draws its own picture', () => {
    assert.equal(backgroundApplies(findEffect(MINE, 'fx-drawn')), false);
    assert.equal(backgroundApplies(null), true);
    const plan = videoPlan({ ...choices, effectId: 'fx-drawn' }, IMAGES);
    assert.deepEqual(plan.background, { kind: 'none' });
    assert.equal(plan.camera, false);
  });

  it('falls back to no background when the image is gone', () => {
    assert.deepEqual(videoPlan({ ...choices, background: 'bg-1' }, IMAGES).background, {
      kind: 'image',
      id: 'bg-1',
      url: 'data:image/jpeg;base64,AA',
    });
    assert.deepEqual(videoPlan({ ...choices, background: 'bg-gone' }, IMAGES).background, { kind: 'none' });
  });

  it('knows a plain camera, and which plans draw the same video', () => {
    const plain = videoPlan({ ...choices, background: 'none' }, []);
    assert.equal(isPlainCamera(plain), true);
    assert.equal(isPlainCamera(videoPlan(choices, [])), false);
    const drawn = videoPlan({ ...choices, effectId: 'fx-drawn' }, []);
    // Without the camera, which camera is chosen doesn't change the video.
    assert.equal(samePlan(drawn, { ...drawn, deviceId: 'cam-9' }), true);
    assert.equal(samePlan(plain, { ...plain, deviceId: 'cam-9' }), false);
  });
});

describe('camera choices', () => {
  const devices = [
    { kind: 'audioinput' as const, deviceId: 'mic', label: 'Mic' },
    { kind: 'videoinput' as const, deviceId: 'cam-1', label: 'FaceTime HD Camera' },
    { kind: 'videoinput' as const, deviceId: 'cam-2', label: '' },
  ];

  it('lists cameras, numbering unnamed ones', () => {
    assert.deepEqual(videoInputChoices(devices), [
      { deviceId: 'cam-1', label: 'FaceTime HD Camera' },
      { deviceId: 'cam-2', label: 'Camera 2' },
    ]);
  });

  it('falls back to the first camera when the saved one is gone, or the system default when none are listed', () => {
    const cameras = videoInputChoices(devices);
    assert.equal(selectedVideoInput(cameras, 'cam-2'), 'cam-2');
    assert.equal(selectedVideoInput(cameras, 'unplugged'), 'cam-1');
    assert.equal(selectedVideoInput(videoInputChoices([]), 'cam-2'), 'default');
  });
});
