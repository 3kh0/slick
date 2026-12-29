import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAuthors } from './authors.ts';

test('keys get a link, other names stay text', () => {
  assert.deepEqual(resolveAuthors(['izie', 'Ingo Wolf']), [
    { name: 'Izie', url: 'https://izie.top' },
    { name: 'Ingo Wolf' },
  ]);
  assert.deepEqual(resolveAuthors('someone'), [{ name: 'someone' }]);
  assert.deepEqual(resolveAuthors(''), []);
});
