import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { themeEdges } from '../../ui/themeEdges.ts';

describe('themeEdges', () => {
  const sample = (...rows: number[][]) =>
    themeEdges({
      width: rows[0].length,
      height: rows.length,
      data: new Uint8ClampedArray(rows.flat().flatMap((v) => [v, v, v, 255])),
    });

  it('uses a gradient for a dark star field even around a few bright points', () => {
    assert.deepEqual(sample([14, 255, 8, 40], [255, 255, 255, 255], [12, 20, 10, 255]), { top: true, bottom: true });
  });

  it('uses translucent controls on light backgrounds', () => {
    assert.deepEqual(sample([185, 198], [205, 175]), { top: false, bottom: false });
  });

  it('treats the two edges independently of each other and the centre', () => {
    assert.deepEqual(sample([10, 30], [220, 240], [160, 220]), { top: true, bottom: false });
    assert.deepEqual(sample([200, 190], [0, 0], [20, 30]), { top: false, bottom: true });
  });
});
