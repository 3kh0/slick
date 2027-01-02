import { stickerName, type Sticker } from './stickers.ts';
import { MAX_BYTES, fields, stringField, varint, bytesField, textField } from './proto.ts';
import type { AudioVideoFacade } from './chimeSdk.ts';
import { slackUserIdFromExternalId } from './mediaSession.ts';

const TOPIC = 'awareness-sync-channel';
const TTL_MS = 60_000;
type AwarenessPayload = { fieldName: string; fieldValue: string; fieldTimestampMs?: number };
export type AwarenessMessage = {
  kind: 'broadcast' | 'query' | 'close';
  roomId: string;
  userId: string;
  payloads?: AwarenessPayload[];
};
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
  options: {
    roomId: string;
    localUserId: string;
    localAttendeeId: string;
    onStickersChanged: (values: Map<string, Sticker>) => void;
  },
) {
  const attendees = new Map<string, { sticker: Sticker; expires: number }>();
  let local: Sticker | null = null;
  let selectedAt = 0;
  let active = false;
  let stopped = false;
  let reported = new Map<string, Sticker>();
  let lastQueryResponse = -Infinity;
  let broadcastTimer: ReturnType<typeof setInterval> | undefined;
  let expiryTimer: ReturnType<typeof setInterval> | undefined;

  function notify(): void {
    const next = new Map([...attendees].map(([id, entry]) => [id, entry.sticker] as const));
    if (local) next.set(options.localAttendeeId, local);
    if (next.size === reported.size && [...next].every(([id, value]) => reported.get(id) === value)) return;
    reported = next;
    options.onStickersChanged(next);
  }
  function send(kind: AwarenessMessage['kind'], sticker = local, timestamp = selectedAt): void {
    audioVideo.realtimeSendDataMessage(
      TOPIC,
      encodeAwarenessMessage({
        kind,
        roomId: options.roomId,
        userId: options.localUserId,
        payloads: sticker ? [{ fieldName: 'stickyEmoji', fieldValue: sticker, fieldTimestampMs: timestamp }] : [],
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
      message.senderAttendeeId === options.localAttendeeId ||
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
      const value = event.payloads?.find((payload) => payload.fieldName === 'stickyEmoji')?.fieldValue;
      const sticker = event.kind === 'broadcast' && value && stickerName(value);
      if (sticker) attendees.set(message.senderAttendeeId, { sticker, expires: Date.now() + TTL_MS });
      else attendees.delete(message.senderAttendeeId);
      notify();
    }
  });

  return {
    setSticker(sticker: Sticker | null) {
      if (!active || stopped || sticker === local) return;
      const timestamp = sticker ? Date.now() : 0;
      send('broadcast', sticker, timestamp);
      local = sticker;
      selectedAt = timestamp;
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
    removeAttendee(attendeeId: string) {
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
        local = null;
        attendees.clear();
        notify();
      }
    },
  };
}
