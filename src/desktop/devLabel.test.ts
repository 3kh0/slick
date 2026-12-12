import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { devLabel, labelColor, labelCss, labelTitle, labelWindow, tileBounds, tintIcon } from './devLabel.ts';

test('devLabel only labels dev runs', () => {
  assert.equal(devLabel(false, { SLICK_HOT: '1', SLICK_DEV_LABEL: ' compact-tabs ' }), 'compact-tabs');
  assert.equal(devLabel(false, { SLICK_HOT: '1', SLICK_DEV_LABEL: '  ' }), null);
  assert.equal(devLabel(false, { SLICK_DEV_LABEL: 'compact-tabs' }), null);
  assert.equal(devLabel(true, { SLICK_HOT: '1', SLICK_DEV_LABEL: 'compact-tabs' }), null);
});

test('labelColor is stable per label and differs between labels', () => {
  assert.deepEqual(labelColor('compact-tabs'), labelColor('compact-tabs'));
  assert.notDeepEqual(labelColor('compact-tabs'), labelColor('window-labels'));
  for (const c of labelColor('main')) assert.ok(c >= 0 && c <= 255);
});

test('labelTitle prefixes once', () => {
  assert.equal(labelTitle('tabs', 'Slack'), '[tabs] Slack');
  assert.equal(labelTitle('tabs', '[tabs] Slack'), '[tabs] Slack');
});

test('labelCss quotes the label and hides it from assistive tech', () => {
  assert.match(labelCss('a"b\\c', 'darwin'), /content: "a\\"b\\\\c" \/ '';/);
});

function fakeWindow(initial: string) {
  const window = Object.assign(new EventEmitter(), {
    native: initial,
    css: [] as string[],
    webContents: Object.assign(new EventEmitter(), {
      insertCSS: async (css: string) => void window.css.push(css),
    }),
    setTitle(title: string) {
      window.native = title;
    },
    getTitle() {
      return window.native;
    },
  });
  return window;
}

test('labelWindow labels the native title but not getTitle', () => {
  const window = fakeWindow('Slack');
  labelWindow(window as unknown as Electron.BrowserWindow, 'tabs', 'darwin');
  assert.equal(window.native, '[tabs] Slack');
  assert.equal(window.getTitle(), 'Slack');

  window.setTitle('Settings Editor');
  assert.equal(window.native, '[tabs] Settings Editor');
  assert.equal(window.getTitle(), 'Settings Editor');

  let prevented = false;
  window.emit('page-title-updated', { preventDefault: () => (prevented = true) }, 'general - Slack');
  assert.ok(prevented);
  assert.equal(window.native, '[tabs] general - Slack');
});

test('labelWindow injects the CSS into each new document', async () => {
  const window = fakeWindow('Slack');
  labelWindow(window as unknown as Electron.BrowserWindow, 'tabs', 'darwin');
  window.webContents.emit('dom-ready');
  window.webContents.emit('dom-ready');
  await Promise.resolve();
  assert.equal(window.css.length, 2);
  assert.equal(window.css[0], labelCss('tabs', 'darwin'));
});

function whiteTile(size: number) {
  const bitmap = new Uint8Array(size * size * 4);
  for (let i = 0; i < bitmap.length; i += 4) bitmap.set([255, 255, 255, 255], i);
  return bitmap;
}

test('tintIcon keeps transparency, recolours the tile and tapes the corner', () => {
  const size = 100;
  const bitmap = whiteTile(size);
  bitmap.set([0, 0, 0, 0], 0);
  const out = tintIcon(bitmap, size, size, 'main');
  const px = (x: number, y: number) => [...out.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
  assert.deepEqual(px(0, 0), [0, 0, 0, 0]);
  const [r, g, b] = labelColor('main');
  assert.deepEqual(px(10, 50), [b, g, r, 255]);
  const tape = new Set([px(78, 74), px(84, 68)].map(String));
  assert.ok(tape.has(String([24, 24, 24, 255])));
  assert.ok(tape.has(String([0, 204, 255, 255])));
});

test('tileBounds finds the opaque tile inside the margin', () => {
  const size = 10;
  const bitmap = new Uint8Array(size * size * 4);
  for (let y = 2; y < 8; y++) for (let x = 1; x < 9; x++) bitmap[(y * size + x) * 4 + 3] = 255;
  bitmap[3] = 40;
  assert.deepEqual(tileBounds(bitmap, size, size), { x: 1, y: 2, width: 8, height: 6 });
  assert.deepEqual(tileBounds(new Uint8Array(16), 2, 2), { x: 0, y: 0, width: 2, height: 2 });
});
