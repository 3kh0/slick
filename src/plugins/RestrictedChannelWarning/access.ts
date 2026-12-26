type Restriction = { role?: string[]; type?: string[]; user?: string[] };
export type RestrictedChannel = {
  properties?: { posting_restricted_to?: Restriction; threads_restricted_to?: Restriction };
};
export type ChannelAccess = { readOnly: boolean; threadOnly: boolean };

export const overrideId = (channelId: string, userId: string): string => `${userId}:${channelId}`;

/** An override expires when either the channel policy or the account changes. */
export function restrictionKey(channel: RestrictedChannel | undefined, userId: string): string {
  return JSON.stringify([
    userId,
    channel?.properties?.posting_restricted_to,
    channel?.properties?.threads_restricted_to,
  ]);
}

function adminOnly(rule: Restriction | undefined, userId: string): boolean {
  const roles = [rule?.role, rule?.type].flatMap((list) => list ?? []);
  return (
    roles.length > 0 && roles.every((role) => role === 'admin' || role === 'org_admin') && !rule?.user?.includes(userId)
  );
}

/** Mirror the restrictions non-admins see without clearing any native restriction. */
export function restrictedAccess(
  channel: RestrictedChannel | undefined,
  userId: string | undefined,
  current: ChannelAccess,
  ignoredKey?: string,
): ChannelAccess | null {
  if (!channel?.properties || !userId || current.readOnly || ignoredKey === restrictionKey(channel, userId))
    return null;
  const { posting_restricted_to: posting, threads_restricted_to: threads } = channel.properties;
  const blockedPost = current.threadOnly || adminOnly(posting, userId);
  const blockedReply = adminOnly(threads, userId);
  const next = {
    readOnly: blockedPost && blockedReply,
    threadOnly: current.threadOnly || (blockedPost && !blockedReply),
  };
  return next.readOnly === current.readOnly && next.threadOnly === current.threadOnly ? null : next;
}

/** 'Post anyway' only dismisses the composer roadblock, not this per-send warning. */
export function broadcastWarningKey(
  channel: RestrictedChannel | undefined,
  userId: string | undefined,
  native: ChannelAccess,
): string | undefined {
  if (!userId || native.readOnly || native.threadOnly || !adminOnly(channel?.properties?.posting_restricted_to, userId))
    return;
  return restrictionKey(channel, userId);
}

type SendArgs = { channelId?: string; replyToTs?: string; shouldBroadcast?: boolean };
type Dispatch = (action: unknown) => unknown;

export function guardBroadcast(
  keyFor: (channelId: string) => string | undefined,
  confirm: () => Promise<boolean>,
  signal: AbortSignal,
) {
  return (original: (...args: any[]) => unknown) =>
    (args: SendArgs | undefined, ...rest: unknown[]) => {
      const { channelId, replyToTs, shouldBroadcast } = args ?? {};
      const key = channelId && replyToTs && shouldBroadcast === true ? keyFor(channelId) : undefined;
      if (!channelId || !key) return original(args, ...rest);

      return async (dispatch: Dispatch) => {
        // Slack restores the draft when this thunk rejects, just as for a failed send.
        if (
          signal.aborted ||
          keyFor(channelId) !== key ||
          !(await confirm()) ||
          signal.aborted ||
          keyFor(channelId) !== key
        )
          throw new Error('Restricted Channel Warning held this reply back');
        return dispatch(original(args, ...rest));
      };
    };
}
