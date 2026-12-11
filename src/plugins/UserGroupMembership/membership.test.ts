import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeMembership } from './membership.ts';

test('leaving and joining preserve every other member from the fresh list', async () => {
  const original = ['UOTHER', 'USELF', 'UNEW'];
  let saved: string[] = [];
  await changeMembership(
    'USELF',
    false,
    async () => original,
    async (users) => {
      saved = users;
    },
    () => true,
  );
  assert.deepEqual(saved, ['UOTHER', 'UNEW']);
  assert.deepEqual(original, ['UOTHER', 'USELF', 'UNEW']);
  await changeMembership(
    'USELF',
    true,
    async () => saved,
    async (users) => {
      saved = users;
    },
    () => true,
  );
  assert.deepEqual(saved, ['UOTHER', 'UNEW', 'USELF']);
});

test('already completed changes and stopped plugins never write', async () => {
  const save = async () => {
    assert.fail('unexpected membership write');
  };
  await changeMembership(
    'USELF',
    true,
    async () => ['USELF'],
    save,
    () => true,
  );
  await changeMembership(
    'USELF',
    false,
    async () => ['UOTHER'],
    save,
    () => true,
  );
  await changeMembership(
    'USELF',
    false,
    async () => ['USELF', 'UOTHER'],
    save,
    () => false,
  );
});

test('missing or invalid member lists and leaving the last member never write', async () => {
  for (const users of [undefined, null, {}, ['USELF', null], ['USELF', ''], ['USELF']]) {
    await assert.rejects(
      changeMembership(
        'USELF',
        false,
        async () => users,
        async () => {
          assert.fail('unexpected membership write');
        },
        () => true,
      ),
    );
  }
});

test('read and write failures propagate without retrying changes', async () => {
  await assert.rejects(
    changeMembership(
      'USELF',
      false,
      async () => {
        throw new Error('read failed');
      },
      async () => {
        assert.fail('unexpected membership write');
      },
      () => true,
    ),
    /read failed/,
  );
  let writes = 0;
  await assert.rejects(
    changeMembership(
      'USELF',
      false,
      async () => ['USELF', 'UOTHER'],
      async () => {
        writes++;
        throw new Error('permission denied');
      },
      () => true,
    ),
    /permission denied/,
  );
  assert.equal(writes, 1);
});
