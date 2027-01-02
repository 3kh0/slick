import assert from 'node:assert/strict';
import { it } from 'node:test';
import { poseBetween, samePose, shrunk, tileFrame, tileFrames, type Pose } from '../../ui/tilePose.ts';

const pose = (x: number, y: number, width: number, height: number, textScale = 1): Pose => ({
  x,
  y,
  width,
  height,
  textScale,
});

it('only moves and scales a tile that keeps its shape', () => {
  const frame = tileFrame(pose(100, 50, 400, 400), pose(0, 0, 200, 200));
  assert.equal(frame.transform, 'translate(-200px, -150px) scale(0.5)');
  assert.equal(frame.cropped, false);
});

it('crops instead of stretching when the shape changes', () => {
  const frame = tileFrame(pose(0, 0, 1600, 900), pose(0, 0, 450, 450));
  assert.match(frame.transform, /scale\(0\.5\)$/);
  assert.match(frame.clipPath, /^inset\(0px 350px /);
  assert.match(frame.caption, /^translate\(350px, 0px\) scale\(2\)$/);
  assert.equal(frame.cropped, true);
});

it('ends exactly on the layout', () => {
  const layout = pose(10, 20, 320, 180, 0.7);
  const last = tileFrames(layout, pose(400, 0, 96, 96, 0.5), layout).at(-1)!;
  assert.equal(last.transform, 'translate(0px, 0px) scale(1)');
  assert.equal(last.cropped, false);
  assert.match(last.caption, /scale\(1\)$/);
});

it('keeps names and corners at the size they look', () => {
  const layout = pose(0, 0, 800, 800);
  const shown = pose(0, 0, 200, 200, 0.5);
  const frame = tileFrame(layout, shown);
  assert.match(frame.caption, /scale\(2\)$/);
  assert.equal(frame.borderRadius, '24px');
});

it('holds buttons in the visible corners at their own size', () => {
  const wide = tileFrame(pose(0, 0, 1600, 900), pose(0, 0, 450, 450));
  assert.equal(wide.topRight, 'translate(-350px, 0px) scale(2)');
  assert.equal(wide.topLeft, 'translate(350px, 0px) scale(2)');
  // Buttons stop shrinking at 22px, before the text does.
  const small = tileFrame(pose(0, 0, 800, 800), pose(0, 0, 200, 200, 0.5));
  assert.equal(small.topRight, `translate(0px, 0px) scale(${22 / 30 / 0.25})`);
});

it('blends poses, and shrinks around the middle', () => {
  assert.deepEqual(poseBetween(pose(0, 0, 100, 100), pose(100, 40, 300, 200, 0.5), 0.5), pose(50, 20, 200, 150, 0.75));
  assert.deepEqual(shrunk(pose(0, 0, 100, 200)), pose(5, 10, 90, 180, 0.9));
  assert.ok(samePose(pose(1, 2, 3, 4), pose(1, 2, 3, 4)));
  assert.ok(!samePose(pose(1, 2, 3, 4), pose(1, 2, 3, 4, 0.5)));
});
