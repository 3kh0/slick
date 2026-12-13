import { inHistory, type ChannelHistory, sliceCovers } from '../../app/slack/messageHistory.ts';
import type { SlackMessage } from '$slick';

export type ListProps = {
  channelId?: string;
  messageContainerType?: string;
  timestamps?: string[];
  oldest?: string | null;
  latest?: string | null;
  reachedStart?: boolean;
  reachedEnd?: boolean;
};

export function timelineTimestamps(
  props: ListProps,
  history: ChannelHistory | undefined,
  archived: Iterable<SlackMessage>,
): string[] | undefined {
  const { timestamps, channelId, oldest, latest, reachedStart, reachedEnd } = props;
  if (props.messageContainerType !== 'Channel' || !channelId || !Array.isArray(timestamps)) return timestamps;
  // Use the native list's selected page, not the bounds of some other loaded page.
  const slices = history?.slices;
  if (!slices?.some((slice) => slice.start === oldest && slice.end === latest)) return timestamps;
  const page = { start: oldest ?? undefined, end: latest ?? undefined };
  const window = { slices: [page], reachedStart, reachedEnd };
  const present = new Set(timestamps);
  const added: string[] = [];
  for (const message of archived) {
    const ts = message.ts;
    if (message.channel !== channelId || !ts || !inHistory(message, undefined) || present.has(ts)) continue;
    // A broadcast may be recorded on both the channel and thread routes.
    if (message.hidden || message.no_display || message._hidden_reply) continue;
    if (sliceCovers(window, page, 0, ts)) {
      present.add(ts);
      added.push(ts);
    }
  }
  return added.length ? [...timestamps, ...added].toSorted() : timestamps;
}
