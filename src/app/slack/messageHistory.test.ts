import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inHistory } from './messageHistory.ts';

test('a parent saved before its first reply stays in its own thread', () => {
  assert.equal(inHistory({ ts: '1.0' }, '1.0'), true);
  assert.equal(inHistory({ ts: '2.0' }, '1.0'), false);
});
