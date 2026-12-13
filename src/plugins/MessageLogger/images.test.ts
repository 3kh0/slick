import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { downloadImage } from './images.ts';

const URL_ = 'https://files.slack.com/files-tmb/T1-F1-abc/image_720.png';
const KB = 1024;

let idle: (() => void)[] = [];
let encodes: { width: number; height: number; quality?: number }[] = [];
let active = 0;
let maxActive = 0;
let encodedSize: (quality: number) => number = () => 10 * KB;
const saved = new Map<string, unknown>();

function stub(name: string, value: unknown) {
  if (!saved.has(name)) saved.set(name, (globalThis as Record<string, unknown>)[name]);
  (globalThis as Record<string, unknown>)[name] = value;
}

class FakeReader extends EventTarget {
  result: string | null = null;
  error = null;
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
      this.dispatchEvent(new Event('load'));
    });
  }
}

class FakeCanvas {
  width: number;
  height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext() {
    return { drawImage() {} };
  }
  async convertToBlob({ type, quality }: { type: string; quality: number }) {
    active++;
    maxActive = Math.max(maxActive, active);
    encodes.push({ width: this.width, height: this.height, quality });
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return new Blob([new Uint8Array(encodedSize(quality))], { type });
  }
}

const serve = (bytes: number) => async () =>
  new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png', 'content-length': String(bytes) } });

const flushIdle = async () => {
  for (let i = 0; i < 50; i++) {
    const ready = idle;
    idle = [];
    ready.forEach((callback) => callback());
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

beforeEach(() => {
  idle = [];
  encodes = [];
  active = maxActive = 0;
  encodedSize = () => 10 * KB;
  stub('FileReader', FakeReader);
  stub('OffscreenCanvas', FakeCanvas);
  stub('createImageBitmap', async () => ({ width: 1600, height: 900, close() {} }));
  stub('requestIdleCallback', (callback: () => void) => idle.push(callback));
});

afterEach(() => {
  for (const [name, value] of saved) (globalThis as Record<string, unknown>)[name] = value;
  saved.clear();
});

test('small images are kept as downloaded', async () => {
  stub('fetch', serve(10 * KB));
  const data = await downloadImage(URL_, new AbortController().signal);
  assert.match(data!, /^data:image\/png;base64,/);
  assert.equal(encodes.length, 0);
});

test('large images are resized and re-encoded only once the page is idle', async () => {
  stub('fetch', serve(200 * KB));
  encodedSize = (quality) => (quality > 0.6 ? 60 * KB : 30 * KB);
  let data: string | null | undefined;
  const done = downloadImage(URL_, new AbortController().signal).then((value) => (data = value));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(encodes.length, 0);
  await flushIdle();
  await done;
  assert.match(data!, /^data:image\/webp;base64,/);
  assert.deepEqual(encodes, [
    { width: 800, height: 450, quality: 0.8 },
    { width: 800, height: 450, quality: 0.5 },
  ]);
});

test('images that never fit are dropped', async () => {
  stub('fetch', serve(200 * KB));
  encodedSize = () => 60 * KB;
  const done = downloadImage(URL_, new AbortController().signal);
  await flushIdle();
  assert.equal(await done, null);
  assert.deepEqual(
    encodes.map((encode) => encode.quality),
    [0.8, 0.5, 0.3],
  );
});

test('only one image is encoded at a time', async () => {
  stub('fetch', serve(200 * KB));
  const signal = new AbortController().signal;
  const done = Promise.all([1, 2, 3].map(() => downloadImage(URL_, signal)));
  await flushIdle();
  const results = await done;
  assert.equal(results.filter(Boolean).length, 3);
  assert.equal(maxActive, 1);
});

test('an image queued when the plugin stops is never encoded', async () => {
  stub('fetch', serve(200 * KB));
  const controller = new AbortController();
  const outcome = downloadImage(URL_, controller.signal).then(
    () => 'resolved',
    () => 'rejected',
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  controller.abort();
  await flushIdle();
  assert.equal(await outcome, 'rejected');
  assert.equal(encodes.length, 0);
});
