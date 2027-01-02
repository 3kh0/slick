import type { SlackChannel } from '$slick';
import { selectable, type Section } from './selection.ts';

export type Action =
  | { type: 'move'; section: Section }
  | { type: 'notify'; level: 'everything' | 'mentions_dms' | 'nothing' | 'mute' | 'unmute'; mobile?: boolean }
  | { type: 'read' | 'leave' };

type Host = {
  dispatch: (name: string, args: object) => Promise<{ ok?: boolean } | undefined>;
  channel: (id: string) => SlackChannel | undefined;
  active: () => boolean;
  signal: AbortSignal;
};

const reason = 'channel-multi-select';

async function apply(action: Action, channelIds: string[], host: Host) {
  const { dispatch, signal } = host;
  switch (action.type) {
    case 'read':
      return dispatch('markChannelsAsRead', { channelIds, displayCount: channelIds.length, reason });
    case 'move':
      return dispatch('performMoveManyChannelsToSection', { channelIds, channelSectionId: action.section.id, reason });
    case 'leave': {
      const [channelId] = channelIds;
      if (host.channel(channelId)?.is_general) throw Error('Required channel');
      const result = await dispatch('leaveConversationApi', {
        channelId,
        closeOptimistically: false,
        abortSignal: signal,
      });
      if (!result?.ok) throw Error('Could not leave channel');
      return;
    }
    case 'notify': {
      const { level, mobile } = action;
      const changeLevel = level !== 'mute' && level !== 'unmute';
      const sync = changeLevel && !!mobile;
      const prefs = [
        ...(changeLevel ? [{ name: 'desktop', value: level, sync }] : []),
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
      if (selectable(host.channel(id))) return true;
      failed.add(id);
      return false;
    });
    if (batch.length) {
      try {
        await apply(action, batch, host);
      } catch {
        for (const id of batch) failed.add(id);
      }
    }
    progress(Math.min(i + size, ids.length));
  }
  return failed;
}
