import type { CallState } from './huddleCall.ts';

export type ThreadTarget = { channelId: string; threadTs: string };
type ThreadCall = Pick<CallState, 'status' | 'channelId' | 'roomId'>;
/** The call's thread once found: whether its pane is open, and the reply count last seen in it. */
export type HuddleThread = ThreadTarget & { roomId: string; open: boolean; seenReplies: number | null };

function threadTarget(value: unknown, fallbackChannel: string): ThreadTarget | null {
  if (!value || typeof value !== 'object') return null;
  const thread = value as Record<string, unknown>;
  const ts = thread.ts ?? thread.thread_root_ts ?? thread.canvas_thread_ts;
  const channelId = thread.channelId ?? (Array.isArray(thread.channels) ? thread.channels[0] : fallbackChannel);
  if (typeof ts !== 'string' || !/^[1-9]\d*\.\d+$/.test(ts)) return null;
  if (typeof channelId !== 'string' || !/^[CDG][A-Z0-9]+$/.test(channelId)) return null;
  return { channelId, threadTs: ts };
}

/** The connected huddle's thread, or null when there's no call or it changed during the lookup. */
export async function findHuddleThread({
  getCall,
  getCachedThread,
  getRoom,
}: {
  getCall: () => ThreadCall;
  getCachedThread: (roomId: string) => unknown;
  getRoom: (roomId: string) => Promise<unknown>;
}): Promise<(ThreadTarget & { roomId: string }) | null> {
  const call = getCall();
  if (call.status !== 'connected' || !call.roomId) return null;
  const roomId = call.roomId;
  const target =
    threadTarget(getCachedThread(roomId), call.channelId) ?? threadTarget(await getRoom(roomId), call.channelId);
  const current = getCall();
  if (current.status !== 'connected' || current.roomId !== roomId || current.channelId !== call.channelId) return null;
  if (!target) throw new Error('The huddle thread is not available yet. Try again in a moment.');
  return { ...target, roomId };
}

/** Replies posted since the pane was last open; nothing while it's open or before it's been seen. */
export function unreadReplies(thread: HuddleThread | null, replies: number | undefined): number {
  if (!thread || thread.open || thread.seenReplies === null || replies === undefined) return 0;
  return Math.max(0, replies - thread.seenReplies);
}
