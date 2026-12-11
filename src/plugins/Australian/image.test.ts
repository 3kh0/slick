import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAnimated, isFlippableImage } from './image.ts';

test('only flips PNG, JPEG and WebP files', () => {
  assert.equal(isFlippableImage(new File([], 'a.png', { type: 'image/png' })), true);
  assert.equal(isFlippableImage(new File([], 'a.jpg', { type: 'image/jpeg' })), true);
  assert.equal(isFlippableImage(new File([], 'a.webp', { type: 'image/webp' })), true);
  assert.equal(isFlippableImage(new File([], 'a.gif', { type: 'image/gif' })), false);
  assert.equal(isFlippableImage(new File([], 'a.svg', { type: 'image/svg+xml' })), false);
  assert.equal(isFlippableImage(new File([], 'a.pdf', { type: 'application/pdf' })), false);
  assert.equal(isFlippableImage(new Blob([], { type: 'image/png' })), false);
  assert.equal(isFlippableImage({ type: 'image/png' }), false);
  assert.equal(isFlippableImage(undefined), false);
});

const chunk = (type: string, length = 0) => {
  const bytes = new Uint8Array(12 + length);
  new DataView(bytes.buffer).setUint32(0, length);
  bytes.set(
    Array.from(type, (char) => char.charCodeAt(0)),
    4,
  );
  return bytes;
};
const pngOf = (...chunks: Uint8Array<ArrayBuffer>[]) =>
  new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks], { type: 'image/png' });
const webpOf = (flags: number) => {
  const bytes = new Uint8Array(30);
  bytes.set(Array.from('RIFF\0\0\0\0WEBPVP8X', (char) => char.charCodeAt(0)));
  bytes[20] = flags;
  return new Blob([bytes], { type: 'image/webp' });
};

test('spots animated PNG and WebP files', async () => {
  assert.equal(await isAnimated(pngOf(chunk('IHDR', 13), chunk('IDAT', 4), chunk('IEND'))), false);
  assert.equal(await isAnimated(pngOf(chunk('IHDR', 13), chunk('acTL', 8), chunk('IDAT', 4))), true);
  assert.equal(await isAnimated(pngOf(chunk('IHDR', 13), chunk('IDAT', 4), chunk('acTL', 8))), false);
  assert.equal(await isAnimated(webpOf(0x02)), true);
  assert.equal(await isAnimated(webpOf(0x10)), false);
  assert.equal(await isAnimated(new Blob([], { type: 'image/jpeg' })), false);
});
