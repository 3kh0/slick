import assert from 'node:assert/strict';
import { test } from 'node:test';
import { channelOf, entryOptions, entryResults, parseIds, senderOf, takeIds } from './idList.ts';

const member = (id: string, extra: object = {}) => ({
  type: 'member',
  item: { id, name: id.toLowerCase(), profile: { display_name: `Name ${id}`, real_name: `Real ${id}` }, ...extra },
});

test('parseIds reads the comma-separated lists people already have saved', () => {
  assert.deepEqual(parseIds(' U0000001, A08GT3TM7A4,,U0000001 '), ['U0000001', 'A08GT3TM7A4']);
  assert.deepEqual(parseIds(''), []);
});

test('takeIds only pulls out IDs once there is a comma', () => {
  assert.deepEqual(takeIds('senders', 'A08GT3TM7A4'), { ids: [], rest: 'A08GT3TM7A4' });
  assert.deepEqual(takeIds('senders', 'A08GT3TM7A4,'), { ids: ['A08GT3TM7A4'], rest: '' });
  assert.deepEqual(takeIds('senders', 'U0000001, orpheus, B0000001'), {
    ids: ['U0000001', 'B0000001'],
    rest: 'orpheus',
  });
});

test('senderOf falls back through the names a member can have', () => {
  assert.equal(senderOf({ id: 'U0000001', name: 'handle' })?.name, 'handle');
  assert.deepEqual(senderOf({ id: 'U0000001', profile: { display_name: '', real_name: 'Real' } }), {
    id: 'U0000001',
    name: 'Real',
    detail: undefined,
    image: undefined,
  });
  assert.equal(senderOf({ id: 'S0000001', name: 'group' }), undefined);
  assert.equal(senderOf(undefined), undefined);
});

test('entryResults keeps people and bots, without duplicates, chosen or deactivated members', () => {
  const results = [
    member('U0000001'),
    member('U0000001'),
    member('U0000002', { is_bot: true }),
    member('U0000003', { deleted: true }),
    member('U0000004'),
    { type: 'broadcastKeyword', item: { id: 'here' } },
  ];
  assert.deepEqual(
    entryResults('senders', results, ['U0000004']).map(({ id }) => id),
    ['U0000001', 'U0000002'],
  );
  assert.deepEqual(entryResults('senders', undefined, []), []);
});

test('channel lists take channel IDs and channel rows only', () => {
  assert.deepEqual(takeIds('channels', 'C0000001, U0000001'), { ids: ['C0000001'], rest: 'U0000001' });
  assert.deepEqual(channelOf({ id: 'C0000001', name: 'lounge', is_private: true }), {
    id: 'C0000001',
    name: '#lounge',
    detail: 'Private',
  });
  const results = [member('U0000001'), { type: 'channel', item: { id: 'C0000001', name: 'lounge' } }];
  assert.deepEqual(
    entryResults('channels', results, []).map(({ name }) => name),
    ['#lounge'],
  );
});

test('entryOptions hides stale rows while the next search is pending', () => {
  const found = { query: 'alice', results: [member('U0000001')] };
  assert.equal(entryOptions('senders', 'alice', found, []).length, 1);
  assert.deepEqual(entryOptions('senders', 'bob', found, []), []);
  assert.deepEqual(entryOptions('senders', '', found, []), []);
  assert.deepEqual(
    entryOptions('senders', 'A0000002', found, []).map((s) => s.id),
    ['A0000002'],
  );
  assert.deepEqual(entryOptions('senders', 'A0000002', found, ['A0000002']), []);
});

test('channel searches hide stale rows and accept a pasted ID immediately', () => {
  const found = { query: 'lounge', results: [{ type: 'channel', item: { id: 'C0000001', name: 'lounge' } }] };
  assert.equal(entryOptions('channels', 'lounge', found, []).length, 1);
  assert.deepEqual(entryOptions('channels', 'other', found, []), []);
  assert.deepEqual(
    entryOptions('channels', 'C0000002', found, []).map((row) => row.id),
    ['C0000002'],
  );
  assert.deepEqual(entryOptions('channels', 'C0000002', found, ['C0000002']), []);
});
