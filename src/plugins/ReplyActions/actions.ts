import type { SlickAPI } from '$slick';
import type { Rule } from './rules.ts';
import { reminderTime } from './reminders.ts';

type Activity = { threadTs?: string; channelId?: string; messageTs?: string; type?: string; isUnread?: boolean };
export type Origin = { channelId: string; threadTs?: string; windowId: string };
export type Dispatch = (name: string, options: Record<string, unknown>) => Promise<any>;

export function nextUnread(items: Activity[], origin: Origin) {
  return items
    .filter(
      (item) =>
        item.channelId === origin.channelId &&
        item.threadTs &&
        item.threadTs !== origin.threadTs &&
        item.isUnread !== false &&
        item.type !== 'message_reaction' &&
        (item.type === 'thread_v2' || item.messageTs !== item.threadTs),
    )
    .map((item) => item.threadTs!)
    .toSorted()[0];
}

function view(state: any, windowId: string, container: string) {
  const prefix =
    windowId === 'main' && container !== 'split' && container !== 'floating'
      ? `main::${state.window?.main?.activeTab}`
      : windowId;
  return state.view?.[`v2::${prefix}::${container}`];
}

export function currentView(state: any, origin: Origin) {
  if (!state) return;
  const { windowId, channelId, threadTs } = origin;
  for (const container of ['secondary', 'primary', 'split', 'floating']) {
    const active = view(state, windowId, container);
    if (!active) continue;
    if (threadTs ? active.params?.threadId === `${channelId}-${threadTs}` : active.id === channelId) {
      return container;
    }
  }
}

async function navigate(rule: Rule, origin: Origin, state: () => any, dispatch: Dispatch, stillHere: () => boolean) {
  if (rule.navigation === 'stay' || !stillHere()) return;
  const { channelId, threadTs, windowId } = origin;
  if (rule.navigation === 'back') return dispatch('triggerNavigateBack', {});
  if (!threadTs) return;
  if (rule.navigation === 'next') {
    await dispatch('fetchActivitiesForChannel', { channelId, fetchNew: true, types: ['thread_v2'] });
    if (!stillHere()) return;
    const next = nextUnread(state()?.activityIA4?.channelActivityLists?.[channelId] ?? [], origin);
    if (next) return dispatch('navigateToThread', { channelId, ts: next });
  }
  const container = currentView(state(), origin);
  if (container === 'secondary') return dispatch('closeFlexpane', {});
  if (container === 'split' || container === 'floating') return dispatch('legacyRemoveView', { windowId, container });
  if (container === 'primary' || rule.navigation === 'next') return dispatch('navigateToChannel', { channelId });
}

export type SendContext = {
  api: SlickAPI;
  origin: Origin;
  dispatch: Dispatch;
  stillHere: () => boolean;
  permalink: () => Promise<string>;
  notify: (message: string) => void;
};

export async function runActions(rule: Rule, ts: string, text: string, ctx: SendContext) {
  const { api, origin, dispatch, stillHere, permalink, notify } = ctx;
  const { channelId, threadTs } = origin;
  const state = api.redux.getRawState;
  const attempt = async (action: string, fn: () => Promise<unknown>) => {
    if (!api.isActive()) return;
    try {
      await fn();
    } catch {
      if (api.isActive()) notify(`Message sent, but couldn’t ${action}.`);
    }
  };
  const jobs: Promise<unknown>[] = [];
  if (rule.copy)
    jobs.push(
      attempt('copy the link', async () => {
        if (state()?.messages?.[channelId]?.[ts] && (await dispatch('copyLink', { channelId, ts })) !== null) return;
        const url = await permalink();
        if (api.isActive()) await navigator.clipboard.writeText(url);
      }),
    );
  if (rule.unfollow && threadTs)
    jobs.push(
      attempt('unfollow the thread', () =>
        dispatch('updateThreadSubscription', {
          channelId,
          ts: threadTs,
          subscribed: false,
          messageContainerType: 'thread',
        }),
      ),
    );
  if (rule.saved)
    jobs.push(attempt('save the message', () => dispatch('addSavedMessage', { channelId, messageTs: ts })));
  if (rule.todo)
    jobs.push(
      attempt('add the to-do', async () => {
        const dateDue = reminderTime(rule.reminder, text, state()?.userPrefs);
        const custom = rule.reminder === 'custom';
        if (rule.reminder === 'text' && !dateDue) notify('No clear reminder time found. Skipped the reminder.');
        if (!rule.saved) {
          await dispatch('addTodoMessage', { channelId, messageTs: ts, dateDue });
          if (custom && api.isActive()) await dispatch('openLaterCustomModal', { isMsgContext: true, channelId, ts });
          return;
        }
        // A message has one todo_state. A separate linked to-do keeps it in Saved.
        const url = await permalink();
        if (!api.isActive()) return;
        if (custom) {
          const initialDescription = await api.blocks.makeDelta([
            { insert: url, attributes: { link: url } },
            { insert: '\n' },
          ]);
          return dispatch('openLaterCustomModal', { isMsgContext: false, initialDescription });
        }
        const description = [
          { type: 'rich_text', elements: [{ type: 'rich_text_section', elements: [{ type: 'link', url }] }] },
        ];
        await dispatch('addStandaloneTodo', { description, dateDue });
      }),
    );
  await Promise.all(jobs);
  await attempt('navigate after sending', () => navigate(rule, origin, state, dispatch, stillHere));
}
