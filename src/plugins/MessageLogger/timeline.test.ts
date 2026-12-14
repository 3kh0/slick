import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timelineTimestamps, type ListProps } from './timeline.ts';

const at = (fraction: string) => `1700000000.${fraction}`;
const read = at('000001');
const archived = at('000002');
const unread = at('000003');
const trailingDelete = at('000004');
const raw = [read, unread];
const first = { start: read, end: unread, timestamps: raw };
const history = { slices: [first], reachedEnd: true };
const props = {
  channelId: 'C1',
  messageContainerType: 'Channel',
  timestamps: raw,
  oldest: read,
  latest: unread,
  reachedEnd: true,
  firstUnreadTs: unread,
  lastReadTs: read,
};

const deleted = (ts: string, other = {}) => ({ ts, channel: 'C1', ...other });

test('inline rows include new deletes but do not change mixed genuine unread inputs', () => {
  const rows = timelineTimestamps(props, history, [deleted(trailingDelete), deleted(archived), deleted(archived)]);
  assert.deepEqual(rows, [read, archived, unread, trailingDelete]);
  assert.deepEqual(props.timestamps, [read, unread]);
  assert.equal(props.firstUnreadTs, unread);
  assert.equal(props.lastReadTs, read);
  assert.equal(history.slices[0]?.timestamps.at(-1), unread);
});

test('only the current channel and loaded page get inline deletes; do not fill history gaps', () => {
  const newer = { start: at('000010'), end: at('000015'), timestamps: [at('000011')] };
  const window = { slices: [first, newer], reachedEnd: true };
  const page: ListProps = { ...props, reachedEnd: false };
  assert.deepEqual(timelineTimestamps(page, window, [deleted(trailingDelete), deleted(archived)]), [
    read,
    archived,
    unread,
  ]);
  assert.equal(timelineTimestamps({ ...page, oldest: at('000005') }, window, [deleted(archived)]), raw);
  assert.equal(timelineTimestamps(page, window, [deleted(archived, { channel: 'C2' })]), raw);
  assert.equal(timelineTimestamps({ ...page, messageContainerType: 'Punreads' }, window, [deleted(archived)]), raw);
});

test('thread-only replies stay out of channel rows; broadcast replies stay inline', () => {
  assert.deepEqual(
    timelineTimestamps(props, history, [
      deleted(archived, { thread_ts: read }),
      deleted(trailingDelete, { thread_ts: read, subtype: 'thread_broadcast' }),
    ]),
    [read, unread, trailingDelete],
  );
});
