import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { drawSkeleton, parseSkeleton, placeBlock, readSkeleton, saveSkeleton } from './skeleton.ts';
import { blend, parseColor } from './skeletonCapture.ts';

const sidebar = { left: 70, top: 40, right: null, bottom: 4, width: 260, color: '#eeeeee', radius: 0 };
const content = { left: 330, top: 40, right: 4, bottom: 4, width: null, color: '#ffffff', radius: 0 };
const skeleton = { background: '#4a154b', blocks: [sidebar, content] };

test('the outline survives a round trip and malformed ones are refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-skeleton-'));
  assert.equal(readSkeleton(dir), null);
  saveSkeleton(dir, { background: 'red', blocks: [sidebar] });
  assert.equal(readSkeleton(dir), null);
  saveSkeleton(dir, skeleton);
  assert.deepEqual(readSkeleton(dir), skeleton);
  for (const bad of [
    null,
    { ...skeleton, blocks: [] },
    { ...skeleton, blocks: [{ ...sidebar, width: -1 }] },
    { ...skeleton, blocks: [{ ...sidebar, right: 4 }] },
    { ...skeleton, blocks: [{ ...content, left: Number.NaN }] },
  ])
    assert.equal(parseSkeleton(bad), null);
});

test('blocks keep Slack’s layout at any window size', () => {
  assert.deepEqual(placeBlock(sidebar, 1200, 800), { x: 70, y: 40, width: 260, height: 756 });
  assert.deepEqual(placeBlock(content, 1200, 800), { x: 330, y: 40, width: 866, height: 756 });
  assert.equal(placeBlock(content, 300, 20).width, 0);
});

test('colours flatten onto the background', () => {
  assert.deepEqual(parseColor('rgba(255, 255, 255, 0.9)'), [255, 255, 255, 0.9]);
  assert.equal(parseColor('color(srgb 1 1 1)'), null);
  assert.equal(blend([255, 255, 255, 0.5], [0, 0, 0, 1]), '#808080');
});

test('the outline goes once, when the page paints or fails', () => {
  class View extends EventEmitter {
    bounds = { x: 0, y: 0, width: 1200, height: 800 };
    getBounds() {
      return this.bounds;
    }
    children: View[] = [];
    blur?: number;
    setBackgroundColor() {}
    setBackgroundBlur(radius: number) {
      this.blur = radius;
    }
    setBorderRadius() {}
    setBounds(bounds: View['bounds']) {
      this.bounds = bounds;
    }
    addChildView(view: View) {
      this.children.push(view);
    }
    removeChildView(view: View) {
      this.children.splice(this.children.indexOf(view), 1);
    }
  }
  for (const end of ['slick:painted', 'did-fail-load', 'dom-ready']) {
    const ipc = new EventEmitter();
    const webContents = Object.assign(new EventEmitter(), { ipc, getURL: () => 'https://app.slack.com/ssb/first' });
    const window = Object.assign(new EventEmitter(), {
      webContents,
      contentView: new View(),
      isDestroyed: () => false,
    });
    drawSkeleton(window as any, skeleton, View as any);
    assert.equal(window.contentView.children.length, 1);
    assert.equal(window.contentView.children[0].children.length, 2);
    assert.equal(window.contentView.children[0].blur, 0);
    window.contentView.setBounds({ x: 0, y: 0, width: 1200, height: 773 });
    window.contentView.emit('bounds-changed');
    assert.equal(window.contentView.children[0].children[1].bounds.height, 729);
    ipc.emit(end);
    webContents.emit(end);
    assert.equal(window.contentView.children.length, 0);
    assert.equal(window.contentView.listenerCount('bounds-changed'), 0);
    window.emit('closed');
  }
});
