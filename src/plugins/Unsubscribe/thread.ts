export type ThreadTarget = { channelId: string; threadTs: string };

export type ThreadSubState = {
  threadSub?: Record<string, { subscribed?: boolean } | undefined>;
};

const THREAD_TS = /^\d+\.\d+$/;

export function threadKey(channelId: string, threadTs: string) {
  return `${channelId}-${threadTs}`;
}

export function composerThreadKey(channelId?: string, threadTs?: string): string | undefined {
  if (!channelId || !threadTs || !THREAD_TS.test(threadTs)) return;
  return threadKey(channelId, threadTs);
}

export function parseThreadKey(key: string | undefined): ThreadTarget | undefined {
  if (typeof key !== 'string') return;
  const dash = key.lastIndexOf('-');
  if (dash <= 0) return;
  const channelId = key.slice(0, dash);
  const threadTs = key.slice(dash + 1);
  if (!channelId || !THREAD_TS.test(threadTs)) return;
  return { channelId, threadTs };
}

export function subscriptionState(state: ThreadSubState | undefined, key: string): boolean | undefined {
  const subscribed = state?.threadSub?.[key]?.subscribed;
  return typeof subscribed === 'boolean' ? subscribed : undefined;
}
