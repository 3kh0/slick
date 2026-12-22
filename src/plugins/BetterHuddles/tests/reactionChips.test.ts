import assert from 'node:assert/strict';
import { it } from 'node:test';
import { reactionChips, type Burst } from '../ui/reactionChips.ts';

it('shows one name and counts distinct people, keeping the full names and original reaction', () => {
  const wave: Burst = { kind: 'emoji', value: 'wave::skin-tone-4', name: 'Sam Lee', userId: 'A', id: 1, position: 20 };
  const other = { ...wave, name: 'Sam Kay', userId: 'B', id: 2 };
  const gif: Burst = { ...wave, kind: 'gif', value: 'https://media.giphy.com/media/example/giphy.gif', id: 3 };
  const items = [wave, other, gif, { ...wave, id: 4 }];
  assert.deepEqual(reactionChips(items), [
    { reaction: { kind: 'emoji', value: wave.value }, label: 'Sam + 1 more', names: ['Sam Lee', 'Sam Kay'] },
    { reaction: { kind: 'gif', value: gif.value }, label: 'Sam', names: ['Sam Lee'] },
  ]);
  assert.deepEqual(reactionChips(items.slice(2))[1].names, ['Sam Lee']);
});
