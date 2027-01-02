import type { SlackChannel } from '$slick';
import type { NotificationAction } from './notifications.ts';
import { selectable, type Section } from './selection.ts';

export type Action = { type: 'move'; section: Section } | NotificationAction | { type: 'read' | 'leave' };

type Host = {
  dispatch: (name: string, args: object) => Promise<{ ok?: boolean } | undefined>;
  channel: (id: string) => SlackChannel | undefined;
  canLeave: (id: string) => boolean;
  active: () => boolean;
  signal: AbortSignal;
};

const reason = 'channel-multi-select';

export function leaveRestriction(channel: SlackChannel | undefined, canLeave: (id: string) => boolean) {
  if (!channel?.id || !selectable(channel)) return 'Unavailable';
  if (channel.is_general) return 'Required';
  if (!canLeave(channel.id)) return 'Restricted';
}

async function apply(action: Action, channelIds: string[], host: Host, sync: boolean) {
  const { dispatch, signal } = host;
  switch (action.type) {
    case 'read':
      return dispatch('markChannelsAsRead', { channelIds, displayCount: channelIds.length, reason });
    case 'move':
      return dispatch('performMoveManyChannelsToSection', { channelIds, channelSectionId: action.section.id, reason });
    case 'leave': {
      const [channelId] = channelIds;
      const result = await dispatch('leaveConversationApi', {
        channelId,
        closeOptimistically: false,
        abortSignal: signal,
      });
      if (!result?.ok) throw Error('Could not leave channel');
      return;
    }
    case 'notify': {
      const { level } = action;
      const prefs =
        level === 'temporary'
          ? [{ name: 'temp_mute_expiration_ts', value: String(action.until), sync: false }]
          : [
              ...(level === 'everything' || level === 'mentions_dms' ? [{ name: 'desktop', value: level, sync }] : []),
              { name: 'muted', value: String(level === 'mute'), sync: false },
            ];
      // Slack's combined UI thunk swallows rejections. Mirror its client update only after a successful write.
      const result = await dispatch('setMultiNotificationsChannelOverride', { channelIds, prefs, sync, reason });
      if (!result?.ok) throw Error('Could not set notifications');
      for (const channelId of channelIds) {
        for (const pref of prefs) {
          if (!host.active()) return;
          await dispatch('setChannelNotificationOverrideOnClient', {
            ...pref,
            channelId,
            value: pref.name === 'muted' ? pref.value === 'true' : pref.value,
          });
        }
      }
    }
  }
}

export async function runAction(action: Action, ids: string[], host: Host, progress: (done: number) => void) {
  const failed = new Set<string>();
  const size = action.type === 'leave' ? 1 : action.type === 'read' ? ids.length : 50;
  for (let i = 0; i < ids.length && host.active(); i += size) {
    const batch = ids.slice(i, i + size).filter((id) => {
      const channel = host.channel(id);
      if (action.type === 'leave') return !leaveRestriction(channel, host.canLeave);
      if (selectable(channel)) return true;
      failed.add(id);
      return false;
    });
    const groups = Map.groupBy(batch, (id) => 'separateMobile' in action && !action.separateMobile.has(id));
    for (const [sync, group] of groups) {
      if (!host.active()) break;
      try {
        await apply(action, group, host, sync);
      } catch {
        for (const id of group) failed.add(id);
      }
    }
    progress(Math.min(i + size, ids.length));
  }
  return failed;
}
