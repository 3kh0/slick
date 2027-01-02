import assert from 'node:assert/strict';
import { test } from 'node:test';
import { select, empty, selectable, destinations, type Row } from './selection.ts';

const heading: Row = { type: 'sectionHeading', key: 'heading', id: 'section', channelIds: ['A', 'B', 'DM', 'C'] };
const row = (id: string, key = id): Row => ({ type: 'channel', id, key });
const rows = [heading, row('A'), row('DM'), row('B'), row('C'), row('B', 'duplicate'), row('D')];
const eligible = (id: string) => id !== 'DM';

test('Shift ranges follow sidebar order in both directions and skip non-channels and duplicates', () => {
  const anchor = select(empty, rows, rows[4], true, eligible);
  const previous = select(anchor, rows, rows[1], true, eligible);
  assert.deepEqual([...previous.ids], ['C', 'A', 'B']);
  const next = select(previous, rows, rows[6], true, eligible);
  assert.deepEqual([...next.ids], ['C', 'A', 'B', 'D']);
  assert.deepEqual([...anchor.ids], ['C']);
  assert.equal(next.anchor, 'C');
  assert.deepEqual([...select(next, rows, rows[5], false, eligible).ids], ['C', 'A', 'D']);
});

test('a collapsed section toggles all eligible members while retaining other selections', () => {
  const collapsed = [heading, rows[6]];
  const one = select(empty, rows, rows[6], true, eligible);
  const all = select(one, collapsed, heading, true, eligible);
  assert.deepEqual([...all.ids], ['D', 'A', 'B', 'C']);
  assert.deepEqual([...select(all, collapsed, heading, true, eligible).ids], ['D']);
  const missing = select(select(empty, rows, rows[1], true, eligible), collapsed, rows[6], true, eligible);
  assert.deepEqual([...missing.ids], ['A', 'D']);
});

test('only joined, active channels are eligible, including legacy private groups', () => {
  const channel = { is_member: true, is_channel: true };
  assert.ok(selectable(channel));
  assert.ok(selectable({ is_member: true, is_group: true, is_private: true }));
  for (const change of [
    { is_im: true },
    { is_mpim: true },
    { is_member: false },
    { is_archived: true },
    { isNonExistent: true },
  ]) {
    assert.ok(!selectable({ ...channel, ...change }));
  }
  assert.ok(!selectable(undefined));
});

test('move destinations include Starred and Channels in sidebar order, excluding automatic groups', () => {
  const sections = ['stars', 'standard', 'user_group', 'channels', 'direct_messages', 'recent_apps'].map((type) => ({
    type,
    id: type,
  }));
  assert.deepEqual(
    destinations(sections).map((s) => s.id),
    ['stars', 'standard', 'channels'],
  );
});
