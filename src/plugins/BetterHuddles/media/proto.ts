export const MAX_BYTES = 16_384;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

type Field = { number: number; bytes?: Uint8Array; value?: bigint; double?: number };

export function fields(data: Uint8Array): Field[] {
  let offset = 0;
  const result: Field[] = [];
  function readVarint(): bigint {
    let value = 0n;
    for (let i = 0; i < 10; i++) {
      if (offset >= data.length) throw new Error('Truncated varint');
      const byte = data[offset++];
      if (i === 9 && byte > 1) throw new Error('Invalid varint');
      value |= BigInt(byte & 127) << BigInt(i * 7);
      if (!(byte & 128)) return value;
    }
    throw new Error('Invalid varint');
  }
  while (offset < data.length) {
    const key = readVarint();
    const number = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (number < 1 || number > 0x1fffffff) throw new Error('Invalid field');
    const field: Field = { number };
    if (wire === 0) field.value = readVarint();
    else {
      const size = wire === 1 ? 8 : wire === 5 ? 4 : wire === 2 ? Number(readVarint()) : -1;
      if (size < 0 || size > data.length - offset) throw new Error('Invalid length');
      if (wire === 1) field.double = new DataView(data.buffer, data.byteOffset + offset, 8).getFloat64(0, true);
      if (wire === 2) field.bytes = data.subarray(offset, offset + size);
      offset += size;
    }
    result.push(field);
  }
  return result;
}

export function stringField(entries: Field[], number: number): string {
  const field = entries.findLast((entry) => entry.number === number && entry.bytes);
  return field?.bytes ? decoder.decode(field.bytes) : '';
}

export function varint(value: bigint): number[] {
  const bytes: number[] = [];
  do {
    bytes.push(Number(value & 127n) | (value > 127n ? 128 : 0));
    value >>= 7n;
  } while (value);
  return bytes;
}

export function bytesField(number: number, bytes: Uint8Array): number[] {
  if (bytes.length > MAX_BYTES - 4) throw new Error('Message too large');
  return [...varint(BigInt(number * 8 + 2)), ...varint(BigInt(bytes.length)), ...bytes];
}

export function textField(number: number, text: string): number[] {
  return bytesField(number, encoder.encode(text));
}
