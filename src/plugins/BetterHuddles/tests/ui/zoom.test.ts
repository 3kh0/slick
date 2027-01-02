import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NO_ZOOM, pan, wheelFactor, zoomAt } from '../../ui/zoom.ts';

describe('zoom', () => {
  it('keeps the point under the pointer still', () => {
    const at = (zoom: typeof NO_ZOOM, pointer: number) => (pointer - zoom.x) / zoom.scale;
    const once = zoomAt(NO_ZOOM, 2, 0.25, -0.1);
    assert.deepEqual(once, { scale: 2, x: -0.25, y: 0.1 });
    const twice = zoomAt(once, 1.5, 0.3, 0);
    assert.ok(Math.abs(at(once, 0.3) - at(twice, 0.3)) < 1e-9);
  });

  it('stays within the picture and between 1× and 5×', () => {
    assert.deepEqual(pan({ scale: 2, x: 0, y: 0 }, 9, -9), { scale: 2, x: 0.5, y: -0.5 });
    assert.equal(zoomAt(NO_ZOOM, 99, 0, 0).scale, 5);
    assert.equal(zoomAt({ scale: 2, x: 0.5, y: 0.5 }, 0.1, 0, 0), NO_ZOOM);
  });

  it('limits how far one mouse wheel notch goes', () => {
    assert.ok(wheelFactor({ deltaY: -120, deltaMode: 0 }) < 1.3);
    assert.ok(wheelFactor({ deltaY: 3, deltaMode: 1 }) < 1);
  });
});
