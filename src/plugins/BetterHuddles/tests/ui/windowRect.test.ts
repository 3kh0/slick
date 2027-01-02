import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPipWindow } from '../../ui/pipWindow.ts';
import {
  pipSize,
  pipStartSize,
  initialPipRect,
  isPipFrameName,
  isPopoutFrameName,
  isWindowRect,
  parsePipMemory,
  PIP_CARD_SIZE,
  PIP_MIN_SIZE,
  pipControlsOnHover,
  pipLayoutAt,
  pipSingleRow,
  pipShowsGrid,
  pipShowsMedia,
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
    const memory = { left: 200, bottom: 700 };
    assert.deepEqual(initialPipRect(memory, area, { width: 600, height: 400 }), {
      left: 200,
      top: 300,
      width: 600,
      height: 400,
    });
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

describe('pipSize', () => {
  it('starts compact, remembers the last size and always leaves room for controls', () => {
    assert.deepEqual(pipSize(null), PIP_CARD_SIZE);
    assert.deepEqual(pipSize({ width: 700, height: 500 }), { width: 700, height: 500 });
    assert.deepEqual(pipSize({ width: 100, height: 30 }), PIP_MIN_SIZE);
  });
});

it('keeps Wayland shadows out of the desktop card, menu, minimum and remembered position', () => {
  const sizes: number[][] = [];
  const pip = createPipWindow({
    storage: { getItem: () => null, setItem: () => {} },
    startSize: () => pipStartSize('card', true),
    float: async (_, rect, minimum) => {
      sizes.push([rect.width, rect.height, minimum.width, minimum.height]);
      Object.assign(view, {
        innerWidth: rect.width,
        innerHeight: rect.height,
        outerWidth: rect.width + 32,
        outerHeight: rect.height + 42,
      });
      return true;
    },
  });
  const opens: string[] = [];
  const view = {
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 100,
    screenY: 200,
    innerWidth: 380,
    innerHeight: 60,
    outerWidth: 412,
    outerHeight: 102,
    open: (_url: string, _name: string, features: string) => opens.push(features),
  } as unknown as Window;
  for (let i = 0; i < 3; i++) {
    pip.open(view, 'pip');
    pip.fit(view, null);
    pip.remember(view);
    assert.match(opens[i], /width=380,height=60/);
  }
  assert.match(opens[2], /left=100,top=200/);
  pip.fit(view, 'menu');
  pip.fit(view, null);
  assert.deepEqual(sizes, [
    [380, 60, 320, 56],
    [380, 60, 320, 56],
    [380, 60, 320, 56],
    [380, 420, 320, 56],
    [380, 60, 320, 56],
  ]);
});

it('still includes the browser window frame when resizing a web popup', () => {
  const pip = createPipWindow({ storage: { getItem: () => null, setItem: () => {} } });
  const view = {
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 100,
    screenY: 200,
    innerWidth: 380,
    innerHeight: 102,
    outerWidth: 390,
    outerHeight: 142,
    resizeTo: (width: number, height: number) => assert.deepEqual([width, height], [390, 142]),
    moveTo: (left: number, top: number) => assert.deepEqual([left, top], [100, 200]),
  } as unknown as Window;
  pip.fit(view, null);
});

it('restores the compact height after opening a menu and keeps the same resize limits at every size', () => {
  let saved: string | null = null;
  const storage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
  };
  const sizes: number[][] = [];
  const pip = createPipWindow({
    storage,
    float: async (_, bounds, min) => {
      sizes.push([bounds.width, bounds.height, min.width, min.height]);
      return true;
    },
  });
  const view = {
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 180,
    screenY: 450,
    innerWidth: 420,
    outerWidth: 420,
    innerHeight: 130,
    outerHeight: 130,
  } as Window;
  pip.remember(view);
  pip.fit(view, 'menu');
  pip.fit(view, null);
  Object.assign(view, { innerHeight: 475, outerHeight: 475 });
  pip.remember(view);
  pip.fit(view, null);
  assert.deepEqual(sizes, [
    [420, 490, 320, 56],
    [420, 130, 320, 56],
    [420, 475, 320, 56],
  ]);
});

it('grows compact menus downward, clamps at the screen edge and restores the original position', () => {
  for (const top of [100, 780]) {
    const bounds: { left: number; top: number; width: number; height: number }[] = [];
    const pip = createPipWindow({
      storage: { getItem: () => null, setItem: () => {} },
      float: async (_, rect) => {
        bounds.push(rect);
        return true;
      },
    });
    const view = {
      screen: { availWidth: 1440, availHeight: 900 },
      screenX: 400,
      screenY: top,
      innerWidth: 380,
      outerWidth: 380,
      innerHeight: 102,
      outerHeight: 102,
    } as Window;
    pip.fit(view, 'menu');
    assert.deepEqual(bounds[0], { left: 400, top: Math.min(438, top), width: 380, height: 462 });
    Object.assign(view, { innerHeight: 462, outerHeight: 462, screenY: bounds[0].top });
    pip.fit(view, null);
    assert.deepEqual(bounds[1], { left: 400, top, width: 380, height: 102 });
  }
});

describe('parsePipMemory', () => {
  it('keeps the size you chose, but not one saved by an older version', () => {
    const position = { left: 1, bottom: 2 };
    const size = { width: 700, height: 500 };
    assert.deepEqual(parsePipMemory({ ...position, size }), { ...position, size });
    assert.deepEqual(parsePipMemory({ ...position, size: { width: 'x', height: 1 } }), position);
    assert.deepEqual(parsePipMemory({ ...position, width: 700, height: 500 }), position);
    assert.deepEqual(parsePipMemory(position), position);
    assert.equal(parsePipMemory({ left: 1 }), null);
    assert.equal(parsePipMemory({ left: '1', bottom: 2, width: 3, height: 4 }), null);
    assert.equal(parsePipMemory(null), null);
  });
});

it('opens at the size you left it, until you pick a layout', () => {
  let saved: string | null = null;
  const pip = createPipWindow({
    storage: {
      getItem: () => saved,
      setItem: (_, value) => {
        saved = value;
      },
    },
  });
  const opens: string[] = [];
  const view = {
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 100,
    screenY: 200,
    innerWidth: 700,
    innerHeight: 500,
    outerHeight: 500,
    open: (_url: string, _name: string, features: string) => opens.push(features),
  } as unknown as Window;
  pip.remember(view);
  // A new session, after a restart.
  createPipWindow({ storage: { getItem: () => saved, setItem: () => {} } }).open(view, 'pip');
  pip.resetSize();
  pip.open(view, 'pip');
  assert.match(opens[0], /left=100,top=200,width=700,height=500/);
  assert.match(opens[1], /left=100,top=598,width=380,height=102/);
});

it('shows the participant previews only once the card has room above it', () => {
  assert.equal(pipShowsMedia(PIP_CARD_SIZE.height), false);
  assert.equal(pipShowsMedia(239), false);
  assert.equal(pipShowsMedia(240), true);
  assert.equal(pipShowsMedia(420), true);
});

describe('pipShowsGrid', () => {
  it('shows everyone only once the window is big enough', () => {
    assert.equal(pipShowsGrid({ width: 640, height: 420 }), true);
    assert.equal(pipShowsGrid({ width: 639, height: 600 }), false);
    assert.equal(pipShowsGrid({ width: 800, height: 419 }), false);
  });
});

describe("the desktop half's argument checks", () => {
  it('only accepts full huddle names when restoring a pop-out', () => {
    assert.equal(isPopoutFrameName('slick-huddle-T123'), true);
    assert.equal(isPopoutFrameName('slick-huddle-EABC'), true);
    assert.equal(isPopoutFrameName('slick-huddle-default'), true);
    assert.equal(isPopoutFrameName('slick-huddle-pip-auto-T123'), false);
    assert.equal(isPopoutFrameName('slick-huddle-pip-T123'), false);
    assert.equal(isPopoutFrameName('other-window'), false);
    assert.equal(isPopoutFrameName(null), false);
  });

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

it('fits a short or wide PiP in one row without changing the default', () => {
  assert.ok(pipSingleRow({ width: 320, height: 56 }));
  assert.ok(pipSingleRow({ width: 620, height: 102 }));
  assert.ok(!pipSingleRow({ width: 380, height: 102 }));
  assert.ok(!pipSingleRow({ width: 620, height: 240 }));
});

it('uses the chosen layout for the initial popup and the fitted window, including after a resize in a previous call', () => {
  const opens: string[] = [];
  const fits: number[][] = [];
  let layout: 'card' | 'bar' | 'video' = 'card';
  let saved: string | null = null;
  const pip = createPipWindow({
    storage: {
      getItem: () => saved,
      setItem: (_, value) => {
        saved = value;
      },
    },
    startSize: () => pipStartSize(layout),
    float: async (_, bounds) => {
      fits.push([bounds.width, bounds.height]);
      return true;
    },
  });
  const view = {
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 100,
    screenY: 200,
    innerWidth: 700,
    outerWidth: 700,
    innerHeight: 500,
    outerHeight: 500,
    open: (_url: string, _name: string, features: string) => opens.push(features),
  } as unknown as Window;
  layout = 'bar';
  pip.open(view, 'pip');
  pip.fit(view, null);
  pip.remember(view);
  pip.open(view, 'pip');
  pip.fit(view, null);
  layout = 'video';
  pip.resetSize();
  pip.open(view, 'pip');
  pip.fit(view, null);
  assert.match(opens[0], /left=824,top=824,width=600,height=60/);
  assert.match(opens[1], /left=100,top=200,width=700,height=500/);
  assert.match(opens[2], /left=100,top=460,width=380,height=240/);
  assert.deepEqual(fits, [
    [600, 60],
    [700, 500],
    [380, 240],
  ]);
  assert.equal(pipSingleRow(pipStartSize('bar')), true);
  assert.equal(pipShowsMedia(pipStartSize('video').height), true);
  assert.equal(pipShowsGrid(pipStartSize('video')), false);
});

it('uses a short card for hover, keeps the bar inline and never changes the preview size on hover', () => {
  const card = pipStartSize('card', true);
  assert.equal(card.height, 60);
  assert.equal(pipSingleRow(card, true), false);
  assert.equal(pipSingleRow({ width: 320, height: 56 }, true), false);
  assert.deepEqual(pipStartSize('card', false), PIP_CARD_SIZE);
  assert.equal(pipSingleRow(pipStartSize('bar', true), true), true);
  assert.equal(pipSingleRow({ width: 560, height: 120 }, true), true);
  assert.deepEqual(pipStartSize('video', true), pipStartSize('video', false));
  assert.equal(pipSingleRow(pipStartSize('video', true), true), false);
});

it('only keeps a size that differs from the layout, so the layout can still change', () => {
  let layout: 'card' | 'video' = 'card';
  const pip = createPipWindow({
    storage: { getItem: () => null, setItem: () => {} },
    startSize: () => pipStartSize(layout),
  });
  const view = { screenX: 0, screenY: 0, innerWidth: 380, innerHeight: 102, outerHeight: 102 } as Window;
  pip.remember(view);
  assert.equal(pip.customSize(), undefined);
  layout = 'video';
  pip.remember(view);
  assert.deepEqual(pip.customSize(), PIP_CARD_SIZE);
});

it('picking the current layout again undoes your resize, once any open dialog closes', () => {
  const fits: number[][] = [];
  const pip = createPipWindow({
    storage: { getItem: () => null, setItem: () => {} },
    float: async (_, { width, height }) => {
      fits.push([width, height]);
      return true;
    },
  });
  const view = {
    screen: { availWidth: 1440, availHeight: 900 },
    screenX: 100,
    screenY: 200,
    innerWidth: 700,
    outerWidth: 700,
    innerHeight: 200,
    outerHeight: 200,
  } as Window;
  pip.remember(view);
  pip.fit(view, null);
  pip.resetSize({ refit: true });
  pip.remember(view);
  pip.fit(view, 'dialog');
  pip.resetSize({ refit: true });
  pip.fit(view, null);
  assert.deepEqual(fits, [
    [700, 200],
    [380, 102],
    [700, 360],
    [380, 102],
  ]);
});

it('shows controls on hover when a narrow card is too short for them, whatever the setting', () => {
  const smallest = PIP_MIN_SIZE;
  const bar = pipStartSize('bar');
  const video = pipStartSize('video');
  for (const preferred of [false, true]) {
    assert.equal(pipControlsOnHover(smallest, true, preferred), true);
    assert.equal(pipControlsOnHover(smallest, false, preferred), false);
    assert.equal(pipControlsOnHover(bar, true, preferred), false);
    assert.equal(pipControlsOnHover(PIP_CARD_SIZE, true, preferred), preferred);
    assert.equal(pipControlsOnHover(video, true, preferred), preferred);
  }
  assert.equal(pipLayoutAt(smallest, true), 'card');
});

it('tells which layout a size turns into', () => {
  for (const hover of [false, true]) {
    assert.equal(pipLayoutAt({ width: 700, height: 500 }, hover), 'video');
    assert.equal(pipLayoutAt(pipStartSize('bar', hover), hover), 'bar');
    assert.equal(pipLayoutAt(pipStartSize('card', hover), hover), 'card');
    assert.equal(pipLayoutAt(pipStartSize('video', hover), hover), 'video');
  }
});
