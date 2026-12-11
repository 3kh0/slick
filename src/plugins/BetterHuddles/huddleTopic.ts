import type { CallState } from './huddleCall.ts';

export const HUDDLE_TOPIC_MAX_LENGTH = 250;

type TopicCall = Pick<CallState, 'status' | 'roomId'>;

export function roomTopic(room: unknown): string {
  if (!room || typeof room !== 'object') return '';
  const name = (room as { name?: unknown }).name;
  return typeof name === 'string' ? name.trim() : '';
}

function ensureCurrentRoom(getCall: () => TopicCall, roomId: string): void {
  const call = getCall();
  if (call.status !== 'connected' || !roomId || call.roomId !== roomId) throw new Error('This huddle has ended.');
}

export async function loadHuddleTopic({
  getCall,
  roomId,
  getRoom,
}: {
  getCall: () => TopicCall;
  roomId: string;
  getRoom: (roomId: string) => Promise<unknown>;
}): Promise<string> {
  ensureCurrentRoom(getCall, roomId);
  const topic = roomTopic(await getRoom(roomId));
  ensureCurrentRoom(getCall, roomId);
  return topic;
}

export async function setHuddleTopic({
  getCall,
  roomId,
  topic,
  rename,
}: {
  getCall: () => TopicCall;
  roomId: string;
  topic: string;
  rename: (args: { roomId: string; topic: string }) => Promise<unknown>;
}): Promise<string> {
  ensureCurrentRoom(getCall, roomId);
  const trimmed = topic.trim();
  if (!trimmed) throw new Error('Enter a topic.');
  if (trimmed.length > HUDDLE_TOPIC_MAX_LENGTH)
    throw new Error(`Topics can be at most ${HUDDLE_TOPIC_MAX_LENGTH} characters.`);
  await rename({ roomId, topic: trimmed });
  return trimmed;
}
