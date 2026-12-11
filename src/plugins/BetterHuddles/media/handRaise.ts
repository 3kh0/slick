import type { AudioVideoFacade } from './chimeSdk.ts';
import { slackUserIdFromExternalId } from './mediaSession.ts';

const TOPIC = 'awareness-sync-channel';
const TTL_MS = 60_000;
const MAX_BYTES = 16_384;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

type AwarenessPayload = { fieldName: string; fieldValue: string; fieldTimestampMs?: number };
export type AwarenessMessage = {
  kind: 'broadcast' | 'query' | 'close';
  roomId: string;
  userId: string;
  payloads?: AwarenessPayload[];
};
type Field = { number: number; bytes?: Uint8Array; value?: bigint };

function fields(data: Uint8Array): Field[] {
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
      if (wire === 2) field.bytes = data.subarray(offset, offset + size);
      offset += size;
    }
    result.push(field);
  }
  return result;
}

function stringField(entries: Field[], number: number): string {
  const field = entries.findLast((entry) => entry.number === number && entry.bytes);
  return field?.bytes ? decoder.decode(field.bytes) : '';
}

export function decodeAwarenessMessages(data: Uint8Array): AwarenessMessage[] {
  if (data.length > MAX_BYTES) return [];
  try {
    const messages: AwarenessMessage[] = [];
    for (const field of fields(data)) {
      if (!field.bytes || field.number < 11 || field.number > 13) continue;
      const nested = fields(field.bytes);
      const roomId = stringField(nested, 1);
      const userId = stringField(nested, 2);
      if (!roomId || !userId) continue;
      const payloads: AwarenessPayload[] = [];
      if (field.number === 11) {
        for (const payload of nested) {
          if (payload.number !== 3 || !payload.bytes) continue;
          const entries = fields(payload.bytes);
          const timestamp = entries.findLast((entry) => entry.number === 3 && entry.value !== undefined)?.value;
          payloads.push({
            fieldName: stringField(entries, 1),
            fieldValue: stringField(entries, 2),
            ...(timestamp !== undefined && timestamp <= BigInt(Number.MAX_SAFE_INTEGER)
              ? { fieldTimestampMs: Number(timestamp) }
              : {}),
          });
        }
      }
      messages.push({
        kind: field.number === 11 ? 'broadcast' : field.number === 12 ? 'query' : 'close',
        roomId,
        userId,
        payloads,
      });
    }
    return messages;
  } catch {
    return [];
  }
}

function varint(value: bigint): number[] {
  const bytes: number[] = [];
  do {
    bytes.push(Number(value & 127n) | (value > 127n ? 128 : 0));
    value >>= 7n;
  } while (value);
  return bytes;
}

function bytesField(number: number, bytes: Uint8Array): number[] {
  if (bytes.length > MAX_BYTES - 4) throw new Error('Awareness message too large');
  return [...varint(BigInt(number * 8 + 2)), ...varint(BigInt(bytes.length)), ...bytes];
}

function textField(number: number, text: string): number[] {
  return bytesField(number, encoder.encode(text));
}

export function encodeAwarenessMessage(message: AwarenessMessage): Uint8Array {
  const bytes = [...textField(1, message.roomId), ...textField(2, message.userId)];
  if (message.kind === 'broadcast') {
    for (const payload of message.payloads ?? []) {
      const nested = [...textField(1, payload.fieldName), ...textField(2, payload.fieldValue)];
      if (payload.fieldTimestampMs !== undefined) {
        if (!Number.isSafeInteger(payload.fieldTimestampMs) || payload.fieldTimestampMs < 0)
          throw new Error('Invalid timestamp');
        nested.push(24, ...varint(BigInt(payload.fieldTimestampMs)));
      }
      bytes.push(...bytesField(3, new Uint8Array(nested)));
      if (bytes.length > MAX_BYTES) throw new Error('Awareness message too large');
    }
  }
  if (bytes.length > MAX_BYTES) throw new Error('Awareness message too large');
  return new Uint8Array(
    bytesField(message.kind === 'broadcast' ? 11 : message.kind === 'query' ? 12 : 13, new Uint8Array(bytes)),
  );
}

type HandRaiseAudioVideo = Pick<
  AudioVideoFacade,
  'realtimeSendDataMessage' | 'realtimeSubscribeToReceiveDataMessage' | 'realtimeUnsubscribeFromReceiveDataMessage'
>;

export function createHandRaiseControls(
  audioVideo: HandRaiseAudioVideo,
  options: { roomId: string; localUserId: string; onRaisedHandsChanged: (userIds: Set<string>) => void },
): { setHandRaised(enabled: boolean): void; start(): void; removeAttendee(attendeeId: string): void; stop(): void } {
  const attendees = new Map<string, { userId: string; expires: number }>();
  let raised = false;
  let raisedAt = 0;
  let active = false;
  let stopped = false;
  let reported = new Set<string>();
  let lastQueryResponse = -Infinity;
  let broadcastTimer: ReturnType<typeof setInterval> | undefined;
  let expiryTimer: ReturnType<typeof setInterval> | undefined;

  function notify(): void {
    const users = new Set([...attendees.values()].map((entry) => entry.userId));
    if (raised) users.add(options.localUserId);
    if (users.size === reported.size && [...users].every((userId) => reported.has(userId))) return;
    reported = users;
    options.onRaisedHandsChanged(new Set(users));
  }
  function send(kind: AwarenessMessage['kind'], enabled = raised, timestamp = raisedAt): void {
    audioVideo.realtimeSendDataMessage(
      TOPIC,
      encodeAwarenessMessage({
        kind,
        roomId: options.roomId,
        userId: options.localUserId,
        payloads: enabled ? [{ fieldName: 'stickyEmoji', fieldValue: 'raised_hand', fieldTimestampMs: timestamp }] : [],
      }),
    );
  }
  function bestEffort(kind: AwarenessMessage['kind']): void {
    try {
      send(kind);
    } catch {
      /* The next heartbeat retries transient send failures. */
    }
  }

  audioVideo.realtimeSubscribeToReceiveDataMessage(TOPIC, (message) => {
    if (stopped || message.throttled) return;
    const userId = slackUserIdFromExternalId(message.senderExternalUserId);
    if (
      !userId ||
      userId === options.localUserId ||
      !message.senderAttendeeId ||
      message.senderAttendeeId.endsWith('#content')
    )
      return;
    for (const event of decodeAwarenessMessages(message.data)) {
      if (event.roomId !== options.roomId || event.userId !== userId) continue;
      if (event.kind === 'query') {
        if (active && Date.now() - lastQueryResponse >= 500) {
          lastQueryResponse = Date.now();
          bestEffort('broadcast');
        }
        continue;
      }
      const hand =
        event.kind === 'broadcast' &&
        event.payloads?.some(
          (payload) =>
            payload.fieldName === 'stickyEmoji' &&
            /^(?:raised_hand|hand)(?:::skin-tone-[2-6])?$/.test(payload.fieldValue),
        );
      if (hand) attendees.set(message.senderAttendeeId, { userId, expires: Date.now() + TTL_MS });
      else attendees.delete(message.senderAttendeeId);
      notify();
    }
  });

  return {
    setHandRaised(enabled) {
      if (!active || stopped || enabled === raised) return;
      const timestamp = enabled ? Date.now() : 0;
      send('broadcast', enabled, timestamp);
      raised = enabled;
      raisedAt = timestamp;
      notify();
    },
    start() {
      if (active || stopped) return;
      active = true;
      bestEffort('query');
      bestEffort('broadcast');
      broadcastTimer = setInterval(() => bestEffort('broadcast'), 30_000);
      expiryTimer = setInterval(() => {
        for (const [id, entry] of attendees) if (entry.expires <= Date.now()) attendees.delete(id);
        notify();
      }, 5_000);
    },
    removeAttendee(attendeeId) {
      if (attendees.delete(attendeeId)) notify();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(broadcastTimer);
      clearInterval(expiryTimer);
      try {
        audioVideo.realtimeUnsubscribeFromReceiveDataMessage(TOPIC);
      } catch {
        // Teardown must continue if Chime already disconnected.
      } finally {
        if (active) bestEffort('close');
        active = false;
        raised = false;
        attendees.clear();
        notify();
      }
    },
  };
}
