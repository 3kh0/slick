import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import { flippedParts, isFlippableImage, turnTiff } from './image.ts';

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

const bytesOf = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
const flip = async (bytes: Uint8Array, type: string) => {
  const parts = await flippedParts(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  return parts && new Uint8Array(await new Blob(parts).arrayBuffer());
};

function tiff(little: boolean, entries: [tag: number, type: number, value: number][]) {
  const out = new Uint8Array(8 + 2 + entries.length * 12 + 4);
  const view = new DataView(out.buffer);
  out.set(little ? [73, 73, 42, 0] : [77, 77, 0, 42]);
  view.setUint32(4, 8, little);
  view.setUint16(8, entries.length, little);
  entries.forEach(([tag, type, value], i) => {
    view.setUint16(10 + i * 12, tag, little);
    view.setUint16(12 + i * 12, type, little);
    view.setUint32(14 + i * 12, 1, little);
    if (type === 3) view.setUint16(18 + i * 12, value, little);
    else view.setUint32(18 + i * 12, value, little);
  });
  return out;
}

function readTiff(bytes: Uint8Array) {
  const little = bytes[0] === 73;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ifd = view.getUint32(4, little);
  return Array.from({ length: view.getUint16(ifd, little) }, (_, i) => {
    const entry = ifd + 2 + i * 12;
    const type = view.getUint16(entry + 2, little);
    return [
      view.getUint16(entry, little),
      type === 3 ? view.getUint16(entry + 8, little) : view.getUint32(entry + 8, little),
    ];
  });
}

test('turns an existing EXIF orientation by 180°', () => {
  for (const little of [true, false]) {
    for (const [from, to] of [
      [1, 3],
      [3, 1],
      [6, 8],
      [8, 6],
      [2, 4],
      [5, 7],
    ]) {
      const turned = turnTiff(tiff(little, [[0x0112, 3, from]]))!;
      assert.deepEqual(readTiff(turned), [[0x0112, to]]);
    }
  }
});

test('adds an orientation to EXIF without moving the other tags', () => {
  for (const little of [true, false]) {
    const source = tiff(little, [
      [0x010f, 4, 1234],
      [0x0131, 4, 5678],
      [0x8769, 4, 9999],
    ]);
    const turned = turnTiff(source)!;
    assert.deepEqual(turned.subarray(8, source.length), source.subarray(8));
    assert.deepEqual(readTiff(turned), [
      [0x010f, 1234],
      [0x0112, 3],
      [0x0131, 5678],
      [0x8769, 9999],
    ]);
  }
  assert.equal(turnTiff(new Uint8Array(4)), null);
  assert.equal(turnTiff(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)), null);
});

const segment = (marker: number, data: number[]) => [
  0xff,
  marker,
  (data.length + 2) >> 8,
  (data.length + 2) & 255,
  ...data,
];
const scan = [...segment(0xdb, [0, 1, 2]), ...segment(0xda, [3, 4]), 9, 9, 9, 0xff, 0xd9];

test('adds an EXIF orientation after the JFIF header of a JPEG', async () => {
  const app0 = segment(0xe0, bytesOf('JFIF\0rest'));
  const out = (await flip(Uint8Array.from([0xff, 0xd8, ...app0, ...scan]), 'image/jpeg'))!;
  const app1 = 2 + app0.length;
  assert.deepEqual([...out.subarray(0, app1)], [0xff, 0xd8, ...app0]);
  assert.deepEqual([...out.subarray(app1, app1 + 2)], [0xff, 0xe1]);
  const length = (out[app1 + 2] << 8) | out[app1 + 3];
  assert.equal(String.fromCharCode(...out.subarray(app1 + 4, app1 + 10)), 'Exif\0\0');
  assert.deepEqual(readTiff(out.subarray(app1 + 10, app1 + 2 + length)), [[0x0112, 3]]);
  assert.deepEqual([...out.subarray(app1 + 2 + length)], scan);
});

test('rewrites the orientation already in a JPEG', async () => {
  const exif = segment(0xe1, [...bytesOf('Exif\0\0'), ...tiff(false, [[0x0112, 3, 6]])]);
  const out = (await flip(Uint8Array.from([0xff, 0xd8, ...exif, ...scan]), 'image/jpeg'))!;
  assert.equal(out.length, 2 + exif.length + scan.length);
  assert.deepEqual(readTiff(out.subarray(12, 2 + exif.length)), [[0x0112, 8]]);
  assert.deepEqual([...out.subarray(2 + exif.length)], scan);
  assert.equal(await flip(Uint8Array.of(0, 1, 2, 3), 'image/jpeg'), null);
});

const chunk = (type: string, data: number[]) => {
  const size = [data.length & 255, (data.length >> 8) & 255, 0, 0];
  return [...bytesOf(type), ...size, ...data, ...(data.length & 1 ? [0] : [])];
};
const riff = (...chunks: number[][]) => {
  const body = [...bytesOf('WEBP'), ...chunks.flat()];
  return Uint8Array.from([...bytesOf('RIFF'), body.length & 255, body.length >> 8, 0, 0, ...body]);
};
function riffChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  assert.equal(view.getUint32(4, true), bytes.length - 8);
  const found: [string, Uint8Array][] = [];
  for (let offset = 12; offset < bytes.length;) {
    const size = view.getUint32(offset + 4, true);
    found.push([
      String.fromCharCode(...bytes.subarray(offset, offset + 4)),
      bytes.subarray(offset + 8, offset + 8 + size),
    ]);
    offset += 8 + size + (size & 1);
  }
  return found;
}

test('wraps a simple WebP in VP8X and adds an EXIF orientation', async () => {
  const vp8 = [0, 0, 0, 0x9d, 0x01, 0x2a, 40, 0, 20, 0, 7, 7, 7];
  const out = riffChunks((await flip(riff(chunk('VP8 ', vp8)), 'image/webp'))!);
  assert.deepEqual(
    out.map(([type]) => type),
    ['VP8X', 'VP8 ', 'EXIF'],
  );
  assert.deepEqual([...out[0][1]], [0x08, 0, 0, 0, 39, 0, 0, 19, 0, 0]);
  assert.deepEqual([...out[1][1]], vp8);
  assert.deepEqual(readTiff(out[2][1]), [[0x0112, 3]]);

  const vp8l = [0x2f, ...new Uint8Array(Uint32Array.of(39 | (19 << 14) | (1 << 28)).buffer), 5];
  const lossless = riffChunks((await flip(riff(chunk('VP8L', vp8l)), 'image/webp'))!);
  assert.deepEqual([...lossless[0][1]], [0x18, 0, 0, 0, 39, 0, 0, 19, 0, 0]);
});

test('turns the EXIF in an extended WebP and skips animated ones', async () => {
  const vp8x = [0x08 | 0x20, 0, 0, 0, 39, 0, 0, 19, 0, 0];
  const exif = [...bytesOf('Exif\0\0'), ...tiff(true, [[0x0112, 3, 3]])];
  const source = riff(
    chunk('VP8X', vp8x),
    chunk('ICCP', [1, 2, 3]),
    chunk('VP8 ', [4, 5]),
    chunk('EXIF', exif),
    chunk('XMP ', [6]),
  );
  const out = riffChunks((await flip(source, 'image/webp'))!);
  assert.deepEqual(
    out.map(([type]) => type),
    ['VP8X', 'ICCP', 'VP8 ', 'EXIF', 'XMP '],
  );
  assert.equal(String.fromCharCode(...out[3][1].subarray(0, 6)), 'Exif\0\0');
  assert.deepEqual(readTiff(out[3][1].subarray(6)), [[0x0112, 1]]);

  const noExif = riffChunks(
    (await flip(
      riff(chunk('VP8X', [0, 0, 0, 0, 39, 0, 0, 19, 0, 0]), chunk('VP8 ', [4]), chunk('XMP ', [6])),
      'image/webp',
    ))!,
  );
  assert.deepEqual(
    noExif.map(([type]) => type),
    ['VP8X', 'VP8 ', 'EXIF', 'XMP '],
  );
  assert.equal(noExif[0][1][0], 0x08);

  const animated = riff(chunk('VP8X', [0x02, 0, 0, 0, 39, 0, 0, 19, 0, 0]), chunk('ANIM', [0, 0, 0, 0, 0, 0]));
  assert.equal(await flip(animated, 'image/webp'), null);
});

type Png = { width: number; height: number; depth: number; colorType: number; samples: number; pixels: number[][] };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

function packRow(png: Png, pixels: number[][]) {
  const bits: number[] = [];
  for (const pixel of pixels)
    for (const sample of pixel) for (let b = png.depth - 1; b >= 0; b--) bits.push((sample >> b) & 1);
  while (bits.length % 8) bits.push(0);
  return Array.from({ length: bits.length / 8 }, (_, i) =>
    bits.slice(i * 8, i * 8 + 8).reduce((byte, bit) => (byte << 1) | bit, 0),
  );
}

function filterRow(type: number, row: number[], prior: number[], bpp: number) {
  return row.map((value, x) => {
    const a = x >= bpp ? row[x - bpp] : 0;
    const b = prior[x] ?? 0;
    const c = x >= bpp ? (prior[x - bpp] ?? 0) : 0;
    const p = a + b - c;
    const paeth =
      Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
        ? a
        : Math.abs(p - b) <= Math.abs(p - c)
          ? b
          : c;
    return (value - [0, a, b, (a + b) >> 1, paeth][type] + 256) & 255;
  });
}

function crc(bytes: number[]) {
  let c = ~0;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return ~c >>> 0;
}
const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const pngChunk = (type: string, data: number[]) => [
  ...be32(data.length),
  ...bytesOf(type),
  ...data,
  ...be32(crc([...bytesOf(type), ...data])),
];

function encodePng(png: Png, interlaced: boolean, extra: number[] = []) {
  const bpp = Math.max(1, (png.samples * png.depth) >> 3);
  const raw: number[] = [];
  let type = 0;
  for (const [x0, y0, dx, dy] of interlaced ? ADAM7 : [[0, 0, 1, 1]]) {
    let prior: number[] = [];
    for (let y = y0; y < png.height; y += dy) {
      const row: number[][] = [];
      for (let x = x0; x < png.width; x += dx) row.push(png.pixels[y * png.width + x]);
      if (!row.length) continue;
      const packed = packRow(png, row);
      raw.push(type, ...filterRow(type, packed, prior, bpp));
      prior = packed;
      type = (type + 1) % 5;
    }
  }
  const header = [...be32(png.width), ...be32(png.height), png.depth, png.colorType, 0, 0, interlaced ? 1 : 0];
  return Uint8Array.from([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...pngChunk('IHDR', header),
    ...extra,
    ...pngChunk('IDAT', [...deflateSync(Uint8Array.from(raw))]),
    ...pngChunk('tEXt', bytesOf('Comment\0kept')),
    ...pngChunk('IEND', []),
  ]);
}

function decodePng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const chunks: [string, Uint8Array][] = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    assert.equal(view.getUint32(offset + 8 + length), crc([...bytes.subarray(offset + 4, offset + 8 + length)]));
    chunks.push([String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)), data]);
    offset += 12 + length;
  }
  const [, ihdr] = chunks[0];
  const header = new DataView(ihdr.buffer, ihdr.byteOffset);
  const width = header.getUint32(0);
  const height = header.getUint32(4);
  const depth = ihdr[8];
  const samples = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr[9]]!;
  assert.equal(ihdr[12], 0);
  const idat = chunks.filter(([type]) => type === 'IDAT').map(([, data]) => data);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = Math.ceil((width * samples * depth) / 8);
  const bpp = Math.max(1, (samples * depth) >> 3);
  const pixels: number[][] = [];
  let prior: number[] = [];
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    const row: number[] = [];
    raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)).forEach((value, x) => {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = prior[x] ?? 0;
      const c = x >= bpp ? (prior[x - bpp] ?? 0) : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      row.push((value + [0, a, b, (a + b) >> 1, paeth][type]) & 255);
    });
    prior = row;
    const bits = row.flatMap((byte) => Array.from({ length: 8 }, (_, b) => (byte >> (7 - b)) & 1));
    for (let x = 0; x < width; x++) {
      const pixel: number[] = [];
      for (let s = 0; s < samples; s++) {
        const start = (x * samples + s) * depth;
        pixel.push(bits.slice(start, start + depth).reduce((value, bit) => (value << 1) | bit, 0));
      }
      pixels.push(pixel);
    }
  }
  return { width, height, depth, pixels, chunks: chunks.map(([type]) => type) };
}

function image(width: number, height: number, depth: number, colorType: number, samples: number): Png {
  const max = 2 ** depth - 1;
  const pixels = Array.from({ length: width * height }, (_pixel, i) =>
    Array.from({ length: samples }, (_, s) => (i * 37 + s * 101 + ((i * i) % 13)) % (max + 1)),
  );
  return { width, height, depth, colorType, samples, pixels };
}

test('turns PNG pixels exactly and keeps the other chunks', async () => {
  const cases: [number, number, number, number, number][] = [
    [7, 5, 8, 6, 4],
    [6, 4, 8, 2, 3],
    [5, 3, 16, 2, 3],
    [5, 4, 16, 6, 4],
    [9, 3, 8, 4, 2],
    [11, 5, 1, 0, 1],
    [7, 3, 2, 3, 1],
    [5, 6, 4, 0, 1],
  ];
  for (const [width, height, depth, colorType, samples] of cases) {
    const png = image(width, height, depth, colorType, samples);
    const plte =
      colorType === 3
        ? pngChunk(
            'PLTE',
            Array.from({ length: 12 }, (_, i) => i * 20),
          )
        : [];
    for (const interlaced of [false, true]) {
      const out = decodePng((await flip(encodePng(png, interlaced, plte), 'image/png'))!);
      const label = `${width}x${height} depth ${depth} type ${colorType}${interlaced ? ' interlaced' : ''}`;
      assert.equal(out.depth, depth, label);
      assert.deepEqual(out.pixels, png.pixels.toReversed(), label);
      assert.deepEqual(out.chunks, ['IHDR', ...(plte.length ? ['PLTE'] : []), 'IDAT', 'tEXt', 'IEND'], label);
    }
  }
});

test('leaves animated and broken PNGs alone', async () => {
  const png = image(3, 2, 8, 2, 3);
  assert.equal(await flip(encodePng(png, false, pngChunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])), 'image/png'), null);
  assert.equal(await flip(Uint8Array.of(137, 80, 78, 71), 'image/png'), null);
});
