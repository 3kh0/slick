import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mpimLabel } from './surfaces.ts';

test('mpimLabel names the other people, or falls back to the handles', () => {
  const names: Record<string, string> = { U1: 'Ada', U2: 'Grace', U3: 'Me' };
  const nameOf = (id: string) => names[id];
  assert.equal(mpimLabel({ name: '@ada,grace', members: ['U1', 'U3', 'U2'] }, nameOf, 'U3'), 'Ada, Grace');
  assert.equal(mpimLabel({ name: '@ada,grace', members: ['U1', 'U9'] }, nameOf), 'ada, grace');
  assert.equal(mpimLabel({ name: 'mpdm-ada--grace-1' }), 'ada, grace');
  assert.equal(mpimLabel(undefined), 'Group DM');
});
