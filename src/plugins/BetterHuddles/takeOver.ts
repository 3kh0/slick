// Slack's start/join flow keeps its own checks (permissions, capacity, switching
// huddles); where it would open its preview window or join, the pre-join popover opens instead.
export const PREVIEW_THUNK = 'openHuddleInviteWindowWithPreviewThunk';
export const JOIN_THUNK = 'startHuddle';
export const TAKEN_OVER_THUNKS = [PREVIEW_THUNK, JOIN_THUNK] as const;

export interface TakeOverRequest {
  channelId: string;
  muted: boolean;
}

// Channels, private channels, DMs and group DMs.
const CONVERSATION_ID = /^[CDG][A-Z0-9]{2,}$/;

/**
 * The huddle to offer instead of Slack's, or null to let Slack handle it:
 * standalone huddles (links without a conversation) have no channel to
 * rooms.join, so those stay with Slack.
 */
export function takeOverRequest(args: unknown): TakeOverRequest | null {
  if (!args || typeof args !== 'object') return null;
  const { channelId, muted, isStandaloneHuddle } = args as {
    channelId?: unknown;
    muted?: unknown;
    isStandaloneHuddle?: unknown;
  };
  if (isStandaloneHuddle === true) return null;
  if (typeof channelId !== 'string' || !CONVERSATION_ID.test(channelId)) return null;
  return { channelId, muted: muted === true };
}

/** A taken-over thunk's arguments; the preview thunk is a side effect handler, handed the action. */
export function thunkRequest(name: string, args: unknown[]): TakeOverRequest | null {
  const first = args[0] as { payload?: unknown } | undefined;
  return takeOverRequest(name === PREVIEW_THUNK ? first?.payload : first);
}

export function withoutPreview(args: unknown): unknown {
  return takeOverRequest(args) ? { ...(args as object), overrideJoinPreview: true } : args;
}
