import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  expandedPipSize,
  initialPipRect,
  isPipFrameName,
  isWindowRect,
  parsePipMemory,
  PIP_CARD_SIZE,
  PIP_MIN_EXPANDED,
  pipShowsGrid,
  resizePipRect,
} from '../../ui/windowRect.ts';

const area = { left: 0, top: 25, width: 1440, height: 875 };

describe('initialPipRect', () => {
  it('opens the card in the bottom-right corner of the screen', () => {
    assert.deepEqual(initialPipRect(null, area), {
      left: 1440 - PIP_CARD_SIZE.width - 16,
      top: 900 - PIP_CARD_SIZE.height - 16,
      ...PIP_CARD_SIZE,
    });
  });

  it('opens where the card was last time, its bottom edge in the same place', () => {
    const memory = { left: 200, bottom: 700, width: 600, height: 400 };
    assert.deepEqual(initialPipRect(memory, area), { left: 200, top: 700 - PIP_CARD_SIZE.height, ...PIP_CARD_SIZE });
  });
});

describe('resizePipRect', () => {
  const card = { left: 900, top: 700, ...PIP_CARD_SIZE };

  it('expands upwards, keeping the card where it is', () => {
    assert.deepEqual(resizePipRect(card, { width: 480, height: 360 }, area), {
      left: 900,
      top: 700 + PIP_CARD_SIZE.height - 360,
      width: 480,
      height: 360,
    });
  });

  it('collapses back onto the same bottom-left corner', () => {
    const expanded = resizePipRect(card, { width: 480, height: 360 }, area);
    assert.deepEqual(resizePipRect(expanded, PIP_CARD_SIZE, area), card);
  });

  it('stays on screen', () => {
    assert.deepEqual(resizePipRect({ left: 1300, top: 40, ...PIP_CARD_SIZE }, { width: 480, height: 360 }, area), {
      left: 1440 - 480,
      top: 25,
      width: 480,
      height: 360,
    });
    assert.deepEqual(resizePipRect(card, { width: 3000, height: 2000 }, area), {
      left: 0,
      top: 25,
      width: 1440,
      height: 875,
    });
  });

  it('works on a screen left of or above the main one', () => {
    const left = { left: -1920, top: -200, width: 1920, height: 1080 };
    assert.deepEqual(resizePipRect({ left: -500, top: 700, ...PIP_CARD_SIZE }, PIP_CARD_SIZE, left), {
      left: -500,
      top: 700,
      ...PIP_CARD_SIZE,
    });
  });
});

describe('expandedPipSize', () => {
  it('defaults, and never goes below the expanded minimum', () => {
    assert.deepEqual(expandedPipSize(null), { width: 480, height: 360 });
    assert.deepEqual(expandedPipSize({ left: 0, bottom: 0, width: 700, height: 500 }), { width: 700, height: 500 });
    assert.deepEqual(expandedPipSize({ left: 0, bottom: 0, width: 100, height: 64 }), PIP_MIN_EXPANDED);
  });
});

describe('parsePipMemory', () => {
  it('keeps only complete, numeric memories', () => {
    assert.deepEqual(parsePipMemory({ left: 1, bottom: 2, width: 3, height: 4 }), {
      left: 1,
      bottom: 2,
      width: 3,
      height: 4,
    });
    assert.equal(parsePipMemory({ left: 1, bottom: 2, width: 3 }), null);
    assert.equal(parsePipMemory({ left: '1', bottom: 2, width: 3, height: 4 }), null);
    assert.equal(parsePipMemory(null), null);
  });
});

describe('pipShowsGrid', () => {
  it('shows everyone only once the window is big enough', () => {
    assert.equal(pipShowsGrid({ width: 640, height: 420 }), true);
    assert.equal(pipShowsGrid({ width: 639, height: 600 }), false);
    assert.equal(pipShowsGrid({ width: 800, height: 419 }), false);
  });
});

describe("the desktop half's argument checks", () => {
  it('only accepts picture-in-picture window names and real rects', () => {
    assert.equal(isPipFrameName('slick-huddle-pip-T123'), true);
    assert.equal(isPipFrameName('slick-huddle-T123'), false);
    assert.equal(isPipFrameName(42), false);
    assert.equal(isWindowRect({ left: -10, top: 0, width: 380, height: 64 }), true);
    assert.equal(isWindowRect({ left: 0, top: 0, width: 0, height: 64 }), false);
    assert.equal(isWindowRect({ left: Number.NaN, top: 0, width: 380, height: 64 }), false);
    assert.equal(isWindowRect(null), false);
  });
});
