import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPath, snapshot } from './state.ts';

test('paths read through slices that keep their entries on the prototype', () => {
  const slice = Object.create({ C1: { name: 'general' } });
  const state = { channels: slice, peers: { self: { isMicrophoneEnabled: false } } };
  assert.deepEqual(readPath(state, 'channels.C1'), { name: 'general' });
  assert.equal(readPath(state, 'peers.self.isMicrophoneEnabled'), false);
  assert.equal(readPath(state, 'peers.missing.deeper'), undefined);
  assert.deepEqual(snapshot(slice).value, { C1: { name: 'general' } });
});

test('credential-looking keys and token values are redacted or refused', () => {
  const state = {
    bootData: { api_token: 'xoxc-123', author: 'U1', nested: { value: 'xoxd-456', cookie: 'd=1' } },
  };
  assert.deepEqual(snapshot(state).value, {
    bootData: { api_token: '[redacted]', author: 'U1', nested: { value: '[redacted]', cookie: '[redacted]' } },
  });
  assert.throws(() => readPath(state, 'bootData.api_token'), /credentials/);
});

test('snapshots are bounded by depth and size and survive cycles', () => {
  const deep = { a: { b: { c: { d: 1 } } }, list: [1, [2, [3]]] };
  const shallow = snapshot(deep, 2);
  assert.deepEqual(shallow.value, { a: { b: '[object]' }, list: [1, '[array(2)]'] });
  assert.equal(shallow.truncated, true);

  const cyclic: Record<string, unknown> = { name: 'loop' };
  cyclic.self = cyclic;
  assert.deepEqual(snapshot(cyclic).value, { name: 'loop', self: '[circular]' });

  const big = snapshot({ items: Array.from({ length: 5000 }, (_, i) => `item-${i}`) }, 3, 1024);
  assert.equal(big.truncated, true);
  assert.ok(JSON.stringify(big.value).length < 4096);
});

test('non-JSON values become JSON-safe', () => {
  const value = snapshot({ when: new Date(0), fn() {}, map: new Map([['k', 1]]), set: new Set([1]), n: NaN }).value;
  assert.deepEqual(value, { when: '1970-01-01T00:00:00.000Z', fn: '[function]', map: { k: 1 }, set: [1], n: 'NaN' });
});
