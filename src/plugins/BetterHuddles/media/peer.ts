import { encodeDrawing, decodeDrawing, type DrawingMessage } from './drawing.ts';
import { isGif } from './giphy.ts';
import type { AudioVideoFacade } from './chimeSdk.ts';
import { slackUserIdFromExternalId } from './mediaSession.ts';
import { bytesField, fields, stringField, textField } from './proto.ts';

const topic = 'data-channel';
export type Reaction = { kind: 'emoji' | 'gif'; value: string };
export type PeerMessage = { kind: 'mute'; target: string } | Reaction | DrawingMessage;
export type PeerEvent = { attendeeId: string; userId: string; message: PeerMessage };

function validReaction({ kind, value }: Reaction) {
  return kind === 'gif' ? isGif(value) : /^[a-z0-9_+-]{1,80}(?:::skin-tone-[2-6])?$/i.test(value);
}

export function encodePeerMessage(sender: string, message: PeerMessage) {
  if (message.kind === 'drawing' || message.kind === 'source' || message.kind === 'capability')
    return new Uint8Array([...encodeDrawing(message, sender), ...textField(4, sender)]);
  if (message.kind !== 'mute' && !validReaction(message)) throw new Error('Invalid reaction');
  const body =
    message.kind === 'mute'
      ? textField(1, message.target)
      : [...textField(1, message.value), 16, message.kind === 'gif' ? 3 : 2];
  return new Uint8Array([
    ...bytesField(message.kind === 'mute' ? 10 : 1, new Uint8Array(body)),
    ...textField(4, sender),
  ]);
}
export function decodePeerMessage(bytes: Uint8Array, sender: string): PeerMessage | undefined {
  if (bytes.length > 2048) return;
  try {
    const outer = fields(bytes);
    const claimed = stringField(outer, 4);
    if (claimed && claimed !== sender) return;
    const entries = outer.filter((f) => [1, 2, 5, 10, 15].includes(f.number));
    if (entries.length !== 1 || !entries[0].bytes) return;
    const nested = fields(entries[0].bytes);
    if (entries[0].number !== 1 && entries[0].number !== 10) return decodeDrawing(entries[0].number, nested, sender);
    const value = stringField(nested, 1);
    if (!value) return;
    if (entries[0].number === 10) return { kind: 'mute', target: value };
    const type = nested.find((f) => f.number === 2)?.value;
    if (type !== undefined && type !== 2n && type !== 3n) return;
    const reaction: Reaction = { kind: type === 3n ? 'gif' : 'emoji', value };
    if (validReaction(reaction)) return reaction;
  } catch {
    return;
  }
}

type PeerChannel = Pick<
  AudioVideoFacade,
  'realtimeSubscribeToReceiveDataMessage' | 'realtimeUnsubscribeFromReceiveDataMessage' | 'realtimeSendDataMessage'
>;
export function peerChannel(av: PeerChannel, local: string, receive: (event: PeerEvent) => void) {
  let closed = false;
  const requests = new Map<string, { last: number; count: number }>();
  const recent = new Map<string, number>();
  const drawingRate = new Map<string, { time: number; count: number }>();
  av.realtimeSubscribeToReceiveDataMessage(topic, (data) => {
    const attendeeId = data.senderAttendeeId;
    const userId = slackUserIdFromExternalId(data.senderExternalUserId);
    if (closed || data.throttled || !userId || !attendeeId || attendeeId === local || attendeeId.includes('#')) return;
    const message = decodePeerMessage(data.data, attendeeId);
    if (!message) return;
    const now = Date.now();
    if (message.kind === 'mute') {
      if (message.target !== local) return;
      const prev = requests.get(attendeeId);
      const count = (prev?.count ?? 0) + 1;
      requests.set(attendeeId, { last: now, count });
      if (count >= 50 || (prev && now - prev.last <= 10000)) return;
    } else if (message.kind === 'drawing') {
      let rate = drawingRate.get(attendeeId);
      if (!rate || now - rate.time >= 1000) drawingRate.set(attendeeId, (rate = { time: now, count: 0 }));
      if (++rate.count > 120) return;
    } else if (message.kind === 'emoji' || message.kind === 'gif') {
      if (now - (recent.get(attendeeId) ?? -Infinity) < 250) return;
      recent.set(attendeeId, now);
    }
    receive({ attendeeId, userId, message });
  });
  return {
    send: (message: PeerMessage) => {
      if (!closed && local) av.realtimeSendDataMessage(topic, encodePeerMessage(local, message));
    },
    stop: () => {
      closed = true;
      av.realtimeUnsubscribeFromReceiveDataMessage(topic);
    },
  };
}
