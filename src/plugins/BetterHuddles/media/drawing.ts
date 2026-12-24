import { bytesField, fields, stringField, textField, varint } from './proto.ts';

export type Point = [number, number];
export type Stroke =
  | { type: 'new' | 'edit'; segment: [Point, Point, Point, Point] }
  | { type: 'end' }
  | { type: 'hue'; hue: number }
  | { type: 'position'; point: Point };
export type DrawingMessage =
  | { kind: 'drawing'; target: string; stroke: Stroke }
  | { kind: 'capability'; enabled: boolean }
  | { kind: 'source'; source: 'desktop:screen' | 'desktop:window' };
export type DrawingEvent = { sender: string; target: string; stroke: Stroke };

function double(field: number, value: number) {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setFloat64(0, value, true);
  return [field * 8 + 1, ...buf];
}
function pointFields([x, y]: Point, index = 1) {
  return [...double(index, x), ...double(index + 1, y)];
}
function encode(stroke: Stroke): number[] {
  switch (stroke.type) {
    case 'end':
      return [8, 3];
    case 'hue':
      return [8, 4, 24, ...varint(BigInt(stroke.hue))];
    case 'position':
      return [8, 5, ...pointFields(stroke.point, 5)];
    default: {
      const bytes = stroke.segment.flatMap((control, i) => bytesField(i + 1, new Uint8Array(pointFields(control))));
      return [8, stroke.type === 'new' ? 1 : 2, ...bytesField(2, new Uint8Array(bytes))];
    }
  }
}

export function encodeDrawing(message: DrawingMessage, sender: string) {
  switch (message.kind) {
    case 'capability':
      return bytesField(5, new Uint8Array([8, Number(message.enabled)]));
    case 'source':
      return bytesField(15, new Uint8Array([...textField(1, message.source), ...textField(2, sender)]));
    case 'drawing':
      return bytesField(2, new Uint8Array([...encode(message.stroke), ...textField(4, message.target)]));
  }
}

type Fields = ReturnType<typeof fields>;
function point(items: Fields, index = 1): Point {
  function coordinate(n: number) {
    const field = items.find((f) => f.number === n);
    if (!field) return 0;
    const value = field.double;
    if (value === undefined || !Number.isFinite(value) || value < -1 || value > 2)
      throw Error('Invalid drawing coordinate');
    return value;
  }
  return [coordinate(index), coordinate(index + 1)];
}
function decodeStroke(items: Fields): Stroke | undefined {
  const type = items.find((f) => f.number === 1)?.value;
  switch (type) {
    case 1n:
    case 2n: {
      const data = items.find((f) => f.number === 2)?.bytes;
      if (!data) return;
      const segments = fields(data);
      function control(index: number) {
        const bytes = segments.find((f) => f.number === index)?.bytes;
        if (!bytes) throw Error('Missing control point');
        return point(fields(bytes));
      }
      return { type: type === 1n ? 'new' : 'edit', segment: [control(1), control(2), control(3), control(4)] };
    }
    case 3n:
      return { type: 'end' };
    case 4n: {
      const hue = Number(items.find((f) => f.number === 3)?.value ?? 0n);
      if (hue <= 360) return { type: 'hue', hue };
      return;
    }
    case 5n:
      return { type: 'position', point: point(items, 5) };
  }
}
export function decodeDrawing(field: number, items: Fields, sender: string): DrawingMessage | undefined {
  if (field === 5) {
    const enabled = items.find((f) => f.number === 1)?.value;
    if (enabled === 0n || enabled === 1n) return { kind: 'capability', enabled: enabled === 1n };
  }
  if (field === 15 && stringField(items, 2) === sender) {
    const source = stringField(items, 1);
    if (source === 'desktop:screen' || source === 'desktop:window') return { kind: 'source', source };
  }
  if (field === 2) {
    const target = stringField(items, 4);
    const stroke = decodeStroke(items);
    if (target && target.length <= 128 && stroke) return { kind: 'drawing', target, stroke };
  }
}
