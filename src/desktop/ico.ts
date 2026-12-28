import path from 'node:path';

export function encodeIco(images: Array<{ size: number; png: Uint8Array }>): Buffer {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + i * 16;
    // 256 is stored as 0.
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

export function ownsIcon(
  icon: string | undefined,
  exe: string,
  dir: string,
  index = 0,
  isDefault?: (file: string) => boolean,
): boolean {
  if (index !== 0) return false;
  if (!icon) return true;
  const file = icon.toLowerCase();
  return (
    file === exe.toLowerCase() ||
    (path.win32.dirname(file) === dir.toLowerCase() && /^[a-f0-9]{16}\.ico$/.test(path.win32.basename(file))) ||
    !!isDefault?.(icon)
  );
}
