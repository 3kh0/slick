import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createHuddleHistory } from '../../ui/huddleHistory.ts';

const entry = (id: string) => ({
  id,
  teamId: 'T',
  isIA4: true as const,
  activeTab: 'home',
  state: { primary: { id: 'C1' } } as Record<string, unknown>,
});

it('keeps the huddle and the identical channel underneath it reachable in both directions', () => {
  const channel = entry('channel');
  let current = channel;
  let pushes = 0;
  const pages = createHuddleHistory(
    () => current,
    (source) => {
      pushes++;
      current = { ...source, id: 'huddle' };
      assert.ok(pages.canStep({ stack: [current, channel], index: 0 }, 1));
    },
  );
  pages.open('T');
  const huddle = current;
  const stack = [huddle, channel];
  pages.open('T');
  assert.equal(pushes, 1);
  assert.deepEqual(channel, entry('channel'));
  assert.ok(pages.isPage());
  assert.ok(pages.canStep({ stack, index: 0 }, 1));
  assert.equal(pages.canStep({ stack, index: 0 }, -1), false);
  current = channel;
  assert.ok(pages.keepStep(true));
  assert.equal(pages.isPage(), false);
  assert.ok(pages.canStep({ stack, index: 1 }, -1));
  assert.equal(pages.canStep({ stack, index: 1 }, 1), false);
  current = huddle;
  assert.ok(pages.keepStep(false));
  pages.reset();
  assert.equal(pages.isPage(), false);
  assert.equal(pages.keepStep(false), false);
  assert.equal(pages.canStep({ stack, index: 1 }, -1), false);
});

it('remembers multiple visits but never revives a previous call or changes ordinary channel navigation', () => {
  let current = entry('a');
  const pages = createHuddleHistory(
    () => current,
    (source) => {
      current = { ...source, id: source.id + '-call' };
    },
  );
  pages.open('T');
  const first = current;
  current = entry('b');
  assert.equal(pages.keepStep(false), false);
  assert.equal(pages.canStep({ stack: [current, entry('a')], index: 0 }, 1), false);
  pages.open('T');
  assert.ok(pages.isPage());
  current = first;
  assert.ok(pages.isPage());
  pages.reset();
  current = entry('c');
  pages.open('T');
  current = first;
  assert.equal(pages.isPage(), false);
  assert.equal(pages.keepStep(false), false);
});

it('leaves unfamiliar history, other workspaces and failed pushes alone', () => {
  let current: unknown;
  const pages = createHuddleHistory(
    () => current,
    () => assert.fail('unexpected push'),
  );
  for (current of [
    null,
    {},
    { ...entry('a'), isIA4: false },
    { ...entry('a'), state: null },
    { ...entry('a'), teamId: 'T2' },
  ]) {
    pages.open('T');
    assert.equal(pages.isPage(), false);
  }
  current = entry('a');
  const unavailable = createHuddleHistory(
    () => current,
    () => {},
  );
  unavailable.open('T');
  assert.equal(unavailable.isPage(), false);
  assert.equal(unavailable.keepStep(true), false);
});
