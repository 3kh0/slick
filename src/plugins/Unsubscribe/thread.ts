export type ThreadTarget = { channelId: string; threadTs: string };

const THREAD_TS = /^\d+\.\d+$/;

export function threadKey(channelId: string, threadTs: string) {
  return `${channelId}-${threadTs}`;
}

export function parseThreadId(threadId: unknown): ThreadTarget | undefined {
  if (typeof threadId !== 'string') return;
  const dash = threadId.indexOf('-');
  if (dash <= 0) return;
  const channelId = threadId.slice(0, dash);
  const threadTs = threadId.slice(dash + 1);
  if (!channelId || !THREAD_TS.test(threadTs)) return;
  return { channelId, threadTs };
}

function sliceKeys(slice: unknown): string[] {
  if (!slice || typeof slice !== 'object') return [];
  return [...new Set([...Object.keys(slice), ...Object.keys(Object.getPrototypeOf(slice) ?? {})])];
}

export function openThreadForChannel(state: any, channelId: string): ThreadTarget | undefined {
  const view = state?.view;
  if (!view || !channelId) return;
  for (const key of sliceKeys(view)) {
    const target = parseThreadId(view[key]?.params?.threadId);
    if (target?.channelId === channelId) return target;
  }
}

export function composerThread(state: any, channelId?: string, threadTs?: string): ThreadTarget | undefined {
  if (channelId && threadTs && THREAD_TS.test(threadTs)) return { channelId, threadTs };
  if (channelId) return openThreadForChannel(state, channelId);
}

export function subscriptionState(state: any, target: ThreadTarget): boolean | undefined {
  const subscribed = state?.threadSub?.[threadKey(target.channelId, target.threadTs)]?.subscribed;
  return typeof subscribed === 'boolean' ? subscribed : undefined;
}
