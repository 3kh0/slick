import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clampThreadWidth, DEFAULT_THREAD_WIDTH, parseThreadWidth } from '../../ui/threadWidth.ts';

describe('clampThreadWidth', () => {
  it('keeps a width that fits', () => {
    assert.equal(clampThreadWidth(420.4, 1200), 420);
  });

  it('never goes below a readable width', () => {
    assert.equal(clampThreadWidth(120, 1200), 300);
  });

  it('leaves the stage room beside the thread', () => {
    assert.equal(clampThreadWidth(1100, 1200), 920);
  });

  it('keeps the minimum width when the window is too small for both', () => {
    assert.equal(clampThreadWidth(500, 400), 300);
  });
});

describe('parseThreadWidth', () => {
  it('reads a saved width', () => {
    assert.equal(parseThreadWidth('512'), 512);
  });

  it('falls back to the default for missing or broken values', () => {
    for (const value of [null, undefined, '', 'wide', -4, Number.NaN])
      assert.equal(parseThreadWidth(value), DEFAULT_THREAD_WIDTH);
  });

  it('raises a saved width below the minimum', () => {
    assert.equal(parseThreadWidth(100), 300);
  });
});
