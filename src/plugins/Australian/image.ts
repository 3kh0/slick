const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function isFlippableImage(file: unknown): file is File {
  return Object.prototype.toString.call(file) === '[object File]' && TYPES.has((file as File).type);
}

export function flippedParts(file: Blob): Promise<BlobPart[] | null> {
  if (file.type === 'image/jpeg') return turnJpeg(file);
  if (file.type === 'image/webp') return turnWebp(file);
  return flipPng(file);
}

export async function flipImage(file: File): Promise<File> {
  try {
    const parts = await flippedParts(file);
    if (!parts) return file;
    const flipped = new File(parts, file.name, { type: file.type, lastModified: file.lastModified });
    // Slack tags some Files with its own fields, like subtype.
    return Object.assign(flipped, file);
  } catch {
    return file;
  }
}

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
const read = async (blob: Blob, start: number, end: number) =>
  new Uint8Array(await blob.slice(start, end).arrayBuffer());

// jpeg and webp only get their exif orientation turned: slack applies it to both, chromium only to jpeg

const TURNED = [3, 3, 4, 1, 2, 7, 8, 5, 6];
const ORIENTATION = 0x0112;
const BARE_TIFF = Uint8Array.of(73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0);
const EXIF_HEADER = Uint8Array.of(69, 120, 105, 102, 0, 0);

function setOrientation(view: DataView, entry: number, value: number, little: boolean) {
  view.setUint16(entry, ORIENTATION, little);
  view.setUint16(entry + 2, 3, little);
  view.setUint32(entry + 4, 1, little);
  view.setUint32(entry + 8, 0);
  view.setUint16(entry + 8, value, little);
}

export function turnTiff(tiff: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (tiff.length < 8) return null;
  const little = tiff[0] === 73 && tiff[1] === 73;
  if (!little && !(tiff[0] === 77 && tiff[1] === 77)) return null;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const ifd = view.getUint32(4, little);
  if (ifd < 8 || ifd + 2 > tiff.length) return null;
  const count = view.getUint16(ifd, little);
  const entries = ifd + 2;
  if (entries + count * 12 + 4 > tiff.length) return null;

  let insertAt = count;
  for (let i = 0; i < count; i++) {
    const entry = entries + i * 12;
    const tag = view.getUint16(entry, little);
    if (tag === ORIENTATION) {
      const current = view.getUint16(entry + 2, little) === 3 ? view.getUint16(entry + 8, little) : 1;
      const out = tiff.slice();
      setOrientation(new DataView(out.buffer), entry, TURNED[current] ?? 3, little);
      return out;
    }
    if (tag > ORIENTATION) {
      insertAt = i;
      break;
    }
  }

  // appending a copy of IFD0 with the extra entry leaves every existing offset valid
  const at = tiff.length + (tiff.length & 1);
  const out = new Uint8Array(at + 2 + (count + 1) * 12 + 4);
  out.set(tiff);
  const outView = new DataView(out.buffer);
  outView.setUint32(4, at, little);
  outView.setUint16(at, count + 1, little);
  out.set(tiff.subarray(entries, entries + insertAt * 12), at + 2);
  setOrientation(outView, at + 2 + insertAt * 12, 3, little);
  out.set(tiff.subarray(entries + insertAt * 12, entries + count * 12 + 4), at + 14 + insertAt * 12);
  return out;
}

function app1(tiff: Uint8Array) {
  const length = tiff.length + 8;
  if (length > 0xffff) throw Error('EXIF too large');
  const out = new Uint8Array(length + 2);
  out.set([0xff, 0xe1, length >> 8, length & 255]);
  out.set(EXIF_HEADER, 4);
  out.set(tiff, 10);
  return out;
}

async function turnJpeg(file: Blob): Promise<BlobPart[] | null> {
  const soi = await read(file, 0, 2);
  if (soi[0] !== 0xff || soi[1] !== 0xd8) return null;
  let insertAt = 2;
  for (let offset = 2; offset + 4 <= file.size;) {
    const head = await read(file, offset, offset + 4);
    if (head[0] !== 0xff) return null;
    const marker = head[1];
    if (marker === 0xff) {
      offset++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const end = offset + 2 + ((head[2] << 8) | head[3]);
    if (marker === 0xe1) {
      const segment = await read(file, offset + 4, end);
      if (ascii(segment, 0, 6) === 'Exif\0\0') {
        const tiff = turnTiff(segment.subarray(6));
        return tiff && [file.slice(0, offset), app1(tiff), file.slice(end)];
      }
    }
    if (marker === 0xe0 && offset === 2) insertAt = end;
    offset = end;
  }
  return [file.slice(0, insertAt), app1(BARE_TIFF), file.slice(insertAt)];
}

type RiffChunk = { type: string; start: number; size: number; end: number };

function riffChunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(8 + data.length + (data.length & 1));
  out.set(Array.from(type, (char) => char.charCodeAt(0)));
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

async function turnWebp(file: Blob): Promise<BlobPart[] | null> {
  const header = await read(file, 0, 12);
  if (ascii(header, 0, 4) !== 'RIFF' || ascii(header, 8, 12) !== 'WEBP') return null;
  const chunks: RiffChunk[] = [];
  for (let offset = 12; offset + 8 <= file.size;) {
    const head = await read(file, offset, offset + 8);
    const size = new DataView(head.buffer).getUint32(4, true);
    const end = offset + 8 + size + (size & 1);
    chunks.push({ type: ascii(head, 0, 4), start: offset, size, end: Math.min(end, file.size) });
    offset = end;
  }
  const first = chunks[0];
  if (!first) return null;

  let vp8x: Uint8Array<ArrayBuffer>;
  if (first.type === 'VP8X') {
    vp8x = await read(file, first.start, first.start + 18);
    if (vp8x[8] & 0x02) return null;
  } else {
    const data = await read(file, first.start + 8, first.start + 18);
    const view = new DataView(data.buffer);
    let width: number, height: number, alpha: boolean;
    if (first.type === 'VP8 ') {
      width = view.getUint16(6, true) & 0x3fff;
      height = view.getUint16(8, true) & 0x3fff;
      alpha = false;
    } else if (first.type === 'VP8L') {
      const bits = view.getUint32(1, true);
      width = (bits & 0x3fff) + 1;
      height = ((bits >>> 14) & 0x3fff) + 1;
      alpha = !!((bits >>> 28) & 1);
    } else return null;
    const fields = new Uint8Array(10);
    fields[0] = alpha ? 0x10 : 0;
    fields.set([(width - 1) & 255, ((width - 1) >> 8) & 255, (width - 1) >> 16], 4);
    fields.set([(height - 1) & 255, ((height - 1) >> 8) & 255, (height - 1) >> 16], 7);
    vp8x = riffChunk('VP8X', fields);
  }
  vp8x = vp8x.slice();
  vp8x[8] |= 0x08;

  const exif = chunks.find((chunk) => chunk.type === 'EXIF');
  let exifChunk: Uint8Array<ArrayBuffer>;
  if (exif) {
    const data = await read(file, exif.start + 8, exif.start + 8 + exif.size);
    const prefixed = ascii(data, 0, 6) === 'Exif\0\0';
    const tiff = turnTiff(data.subarray(prefixed ? 6 : 0));
    if (!tiff) return null;
    exifChunk = riffChunk('EXIF', prefixed ? new Uint8Array([...EXIF_HEADER, ...tiff]) : tiff);
  } else {
    exifChunk = riffChunk('EXIF', BARE_TIFF);
  }

  const body: BlobPart[] = [vp8x];
  const rest = first.type === 'VP8X' ? chunks.slice(1) : chunks;
  const xmp = rest.findIndex((chunk) => chunk.type === 'XMP ');
  rest.forEach((chunk, index) => {
    if (index === xmp && !exif) body.push(exifChunk);
    body.push(chunk === exif ? exifChunk : file.slice(chunk.start, chunk.end));
  });
  if (xmp < 0 && !exif) body.push(exifChunk);
  const riff = header.slice();
  new DataView(riff.buffer).setUint32(4, new Blob(body).size + 4, true);
  return [riff, ...body];
}

// slack strips a png eXIf orientation, so png pixels move instead, losslessly

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(...parts: Uint8Array[]) {
  let c = ~0;
  for (const part of parts) for (let i = 0; i < part.length; i++) c = CRC_TABLE[(c ^ part[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

function pngChunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(
    Array.from(type, (char) => char.charCodeAt(0)),
    4,
  );
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function transform(parts: Uint8Array<ArrayBuffer>[], stream: CompressionStream | DecompressionStream) {
  const writer = stream.writable.getWriter();
  for (const part of parts) void writer.write(part).catch(() => {});
  void writer.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

function unfilter(
  data: Uint8Array,
  pos: number,
  rows: number,
  stride: number,
  bpp: number,
  out: Uint8Array,
  types?: Uint8Array,
) {
  const blank = new Uint8Array(stride);
  for (let y = 0; y < rows; y++) {
    const type = data[pos++];
    if (types) types[y] = type;
    if (pos + stride > data.length) throw Error('Truncated PNG');
    const row = y * stride;
    const prior = y ? out : blank;
    const up = y ? row - stride : 0;
    if (type === 0) out.set(data.subarray(pos, pos + stride), row);
    else if (type === 1) {
      out.set(data.subarray(pos, pos + bpp), row);
      for (let x = bpp; x < stride; x++) out[row + x] = data[pos + x] + out[row + x - bpp];
    } else if (type === 2) {
      for (let x = 0; x < stride; x++) out[row + x] = data[pos + x] + prior[up + x];
    } else if (type === 3) {
      for (let x = 0; x < bpp; x++) out[row + x] = data[pos + x] + (prior[up + x] >> 1);
      for (let x = bpp; x < stride; x++) out[row + x] = data[pos + x] + ((out[row + x - bpp] + prior[up + x]) >> 1);
    } else if (type === 4) {
      for (let x = 0; x < bpp; x++) out[row + x] = data[pos + x] + prior[up + x];
      for (let x = bpp; x < stride; x++) {
        const a = out[row + x - bpp];
        const b = prior[up + x];
        const c = prior[up + x - bpp];
        const pa = b > c ? b - c : c - b;
        const pb = a > c ? a - c : c - a;
        const pc = a + b > c + c ? a + b - c - c : c + c - a - b;
        out[row + x] = data[pos + x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
    } else throw Error('Bad PNG filter');
    pos += stride;
  }
  return pos;
}

function filterRows(image: Uint8Array, rows: number, stride: number, bpp: number, typeOf: (y: number) => number) {
  const out = new Uint8Array(rows * (stride + 1));
  const blank = new Uint8Array(stride);
  for (let y = 0; y < rows; y++) {
    const type = typeOf(y);
    const row = y * stride;
    const target = y * (stride + 1) + 1;
    const prior = y ? image : blank;
    const up = y ? row - stride : 0;
    out[target - 1] = type;
    if (type === 0) out.set(image.subarray(row, row + stride), target);
    else if (type === 1) {
      out.set(image.subarray(row, row + bpp), target);
      for (let x = bpp; x < stride; x++) out[target + x] = image[row + x] - image[row + x - bpp];
    } else if (type === 2) {
      for (let x = 0; x < stride; x++) out[target + x] = image[row + x] - prior[up + x];
    } else if (type === 3) {
      for (let x = 0; x < bpp; x++) out[target + x] = image[row + x] - (prior[up + x] >> 1);
      for (let x = bpp; x < stride; x++)
        out[target + x] = image[row + x] - ((image[row + x - bpp] + prior[up + x]) >> 1);
    } else {
      for (let x = 0; x < bpp; x++) out[target + x] = image[row + x] - prior[up + x];
      for (let x = bpp; x < stride; x++) {
        const a = image[row + x - bpp];
        const b = prior[up + x];
        const c = prior[up + x - bpp];
        const pa = b > c ? b - c : c - b;
        const pb = a > c ? a - c : c - a;
        const pc = a + b > c + c ? a + b - c - c : c + c - a - b;
        out[target + x] = image[row + x] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
    }
  }
  return out;
}

async function flipPng(file: Blob): Promise<BlobPart[] | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!SIGNATURE.every((byte, i) => bytes[i] === byte)) return null;
  const view = new DataView(bytes.buffer);
  const chunks: { type: string; start: number; end: number }[] = [];
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const end = offset + 12 + view.getUint32(offset);
    const type = ascii(bytes, offset + 4, offset + 8);
    if (type === 'acTL') return null;
    chunks.push({ type, start: offset, end });
    if (type === 'IEND') break;
    offset = end;
  }
  const ihdr = chunks[0];
  const idats = chunks.filter((chunk) => chunk.type === 'IDAT');
  if (ihdr?.type !== 'IHDR' || !idats.length || idats.at(-1)!.end > bytes.length) return null;

  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const depth = bytes[24];
  const channels = CHANNELS[bytes[25]];
  const interlaced = bytes[28] === 1;
  if (!channels || !width || !height) return null;
  const bits = channels * depth;
  const bpp = Math.max(1, bits >> 3);
  const stride = Math.ceil((width * bits) / 8);

  const data = await transform(
    idats.map((chunk) => bytes.subarray(chunk.start + 8, chunk.end - 4)),
    new DecompressionStream('deflate'),
  );
  const image = new Uint8Array(stride * height);

  const types = new Uint8Array(height);
  if (!interlaced && bits % 8 === 0) {
    unfilter(data, 0, height, stride, bpp, image, types);
    // rows have no padding here, so a 180° turn is the pixel sequence reversed
    if (bpp === 1) image.reverse();
    else if (bpp === 2) new Uint16Array(image.buffer).reverse();
    else if (bpp === 4) new Uint32Array(image.buffer).reverse();
    else if (bpp === 8) new BigUint64Array(image.buffer).reverse();
    else if (bpp === 3) {
      image.reverse();
      for (let i = 0; i < image.length; i += 3) {
        const byte = image[i];
        image[i] = image[i + 2];
        image[i + 2] = byte;
      }
    } else {
      image.reverse();
      for (let i = 0; i < image.length; i += bpp)
        for (let lo = i, hi = i + bpp - 1; lo < hi; lo++, hi--) {
          const byte = image[lo];
          image[lo] = image[hi];
          image[hi] = byte;
        }
    }
  } else {
    const passes = interlaced ? ADAM7 : [[0, 0, 1, 1]];
    let pos = 0;
    for (const [x0, y0, dx, dy] of passes) {
      const passWidth = Math.ceil((width - x0) / dx);
      const passHeight = Math.ceil((height - y0) / dy);
      if (passWidth <= 0 || passHeight <= 0) continue;
      const passStride = Math.ceil((passWidth * bits) / 8);
      const pass = new Uint8Array(passStride * passHeight);
      pos = unfilter(data, pos, passHeight, passStride, bpp, pass, interlaced ? undefined : types);
      for (let j = 0; j < passHeight; j++) {
        const targetRow = (height - 1 - (y0 + j * dy)) * stride;
        for (let i = 0; i < passWidth; i++) {
          const x = width - 1 - (x0 + i * dx);
          if (bits >= 8) {
            image.set(pass.subarray(j * passStride + i * bpp, j * passStride + i * bpp + bpp), targetRow + x * bpp);
          } else {
            const source = i * bits;
            const value = (pass[j * passStride + (source >> 3)] >> (8 - bits - (source & 7))) & ((1 << bits) - 1);
            const target = x * bits;
            image[targetRow + (target >> 3)] |= value << (8 - bits - (target & 7));
          }
        }
      }
    }
  }

  // reuse each row's original filter; interlaced passes don't map to rows
  const fallback = bytes[25] !== 3 && depth >= 8 ? 4 : 0;
  const filtered = filterRows(image, height, stride, bpp, (y) => (interlaced ? fallback : types[height - 1 - y]));
  const idat = await transform([filtered], new CompressionStream('deflate'));

  const header = bytes.slice(ihdr.start + 8, ihdr.end - 4);
  header[12] = 0;
  const parts: BlobPart[] = [SIGNATURE, pngChunk('IHDR', header)];
  for (const chunk of chunks.slice(1)) {
    if (chunk === idats[0]) parts.push(pngChunk('IDAT', idat));
    else if (chunk.type !== 'IDAT') parts.push(bytes.subarray(chunk.start, chunk.end));
  }
  return parts;
}
