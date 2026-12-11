const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function isFlippableImage(file: unknown): file is File {
  return Object.prototype.toString.call(file) === '[object File]' && TYPES.has((file as File).type);
}

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

// Only the first frame would survive the canvas.
export async function isAnimated(file: Blob): Promise<boolean> {
  if (file.type === 'image/webp') {
    const head = new Uint8Array(await file.slice(0, 21).arrayBuffer());
    return ascii(head, 12, 16) === 'VP8X' && (head[20] & 0x02) !== 0;
  }
  if (file.type !== 'image/png') return false;
  for (let offset = 8; offset + 8 <= file.size;) {
    const header = new DataView(await file.slice(offset, offset + 8).arrayBuffer());
    const type = ascii(new Uint8Array(header.buffer), 4, 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT' || type === 'IEND') return false;
    offset += 12 + header.getUint32(0);
  }
  return false;
}

export async function flipImage(file: File): Promise<File> {
  try {
    if (await isAnimated(file)) return file;
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) return file;
      context.translate(bitmap.width, bitmap.height);
      context.rotate(Math.PI);
      context.drawImage(bitmap, 0, 0);
      const blob = await canvas.convertToBlob({ type: file.type, quality: 0.92 });
      if (blob.type !== file.type) return file;
      const flipped = new File([blob], file.name, { type: blob.type, lastModified: file.lastModified });
      // Slack tags some Files with its own fields, like subtype.
      return Object.assign(flipped, file);
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}
