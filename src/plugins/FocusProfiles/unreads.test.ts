import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adjustActivityBadges,
  adjustTotal,
  clearCounts,
  hiddenActivity,
  hiddenCounts,
  NOTHING_HIDDEN,
} from './unreads.ts';

const hides = (id: string) => id.endsWith('X');
const isDm = (id: string) => id.startsWith('D');

test('clearCounts zeroes counts and keeps everything else', () => {
  const entry = { unreadCnt: 3, unreadHighlightCnt: 1, unreadVIPMentionCnt: 0, unreadVIPThreadTs: '1.0' };
  assert.deepEqual(clearCounts(entry), { ...entry, unreadCnt: 0, unreadHighlightCnt: 0 });
  const read = { unreadCnt: 0, unreadHighlightCnt: 0 };
  assert.equal(clearCounts(read), read);
});

test('hiddenCounts sums only hidden conversations, counting every DM message', () => {
  const state = {
    unreadChannelCounts: {
      C1X: { unreadCnt: 5, unreadHighlightCnt: 2 },
      C2: { unreadCnt: 1, unreadHighlightCnt: 1 },
      D1X: { unreadCnt: 3, unreadHighlightCnt: 0 },
    },
    filteredUnreadChannelCounts: {
      C1X: { unreadCnt: 5, isChannel: true },
      C2: { unreadCnt: 1, isChannel: true },
      D1X: { unreadCnt: 3, isChannel: false },
    },
    unreadCounts: { threadsMentionCountByChannel: { C1X: 1, C2: 4 }, threadsUnreadCountByChannel: { C1X: 2 } },
  };
  assert.deepEqual(hiddenCounts(state, hides, isDm), {
    conversations: 2,
    channelConversations: 1,
    channelMentions: 2,
    dmMentions: 3,
    threadMentions: 1,
    threadUnreads: 2,
    visibleThreads: 4,
  });
});

test('hiddenCounts reads keys Slack keeps on the prototype', () => {
  const all = Object.create({ C1X: { unreadCnt: 1, unreadHighlightCnt: 1 } });
  assert.equal(hiddenCounts({ unreadChannelCounts: all }, hides, isDm).channelMentions, 1);
});

test('adjustTotal takes hidden counts out of every total', () => {
  const hidden = { ...NOTHING_HIDDEN, conversations: 2, channelConversations: 1, channelMentions: 2, dmMentions: 3 };
  assert.equal(adjustTotal('totalUnreads', 10, hidden, hides), 8);
  assert.equal(adjustTotal('totalUnreadChannelConversations', 10, hidden, hides), 9);
  assert.equal(adjustTotal('totalUnreadHighlights', 6, hidden, hides), 1);
  assert.equal(adjustTotal('totalUnreadHighlightsWithoutDms', 1, hidden, hides), 0);
  assert.deepEqual(
    adjustTotal('channelBadges', { channels: 2, dms: 4, thread_mentions: 0, thread_unreads: 0 }, hidden, hides),
    {
      channels: 0,
      dms: 1,
      thread_mentions: 0,
      thread_unreads: 0,
    },
  );
  assert.deepEqual(adjustTotal('threadsMentionCountByChannel', { C1X: 1, C2: 4 }, hidden, hides), { C2: 4 });
  const untouched = { C2: 4 };
  assert.equal(adjustTotal('threadsUnreadCountByChannel', untouched, hidden, hides), untouched);
  assert.equal(adjustTotal('countsLastFetched', 123, hidden, hides), 123);
});

test('threadsHasUnreads turns off only when every unread thread is hidden', () => {
  const onlyHidden = { ...NOTHING_HIDDEN, threadUnreads: 2 };
  assert.equal(adjustTotal('threadsHasUnreads', true, onlyHidden, hides), false);
  assert.equal(adjustTotal('threadsHasUnreads', true, { ...onlyHidden, visibleThreads: 1 }, hides), true);
  assert.equal(adjustTotal('threadsHasUnreads', true, NOTHING_HIDDEN, hides), true);
});

test('Activity badges drop unread items from hidden conversations, by type', () => {
  const state = {
    activity: {
      itemsByKey: {
        a: { type: 'at_user', channelId: 'C1X', isUnread: true },
        b: { type: 'at_user', channelId: 'C2', isUnread: true },
        c: { type: 'dm', channelId: 'D1X', isUnread: true },
        d: { type: 'thread_v2', channelId: 'C1X', isUnread: false },
      },
    },
  };
  const hidden = hiddenActivity(state, (id) => typeof id === 'string' && hides(id));
  assert.deepEqual(hidden, { at_user: 1, dm: 1 });
  const counts = { at_user: 2, dm: 0, thread_v2: 4 };
  assert.deepEqual(adjustActivityBadges(counts, hidden), { at_user: 1, dm: 0, thread_v2: 4 });
  assert.equal(adjustActivityBadges(counts, {}), counts);
});
