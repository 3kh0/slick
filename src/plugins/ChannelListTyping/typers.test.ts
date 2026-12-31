import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSettings } from '../../shared/settings.ts';
import { defaultEnabled, settings } from './meta.ts';
import { createTypingSelector, showTypingIn, typingSentence } from './typers.ts';

test('typersIn skips you, other channels and duplicate thread records', () => {
  const records = {
    r0: { channelId: 'C1', memberId: 'U1' },
    r1: { channelId: 'C1', memberId: 'U1', threadTs: '1.0' },
    r2: { channelId: 'C1', memberId: 'U2', threadTs: '1.0' },
    r3: { channelId: 'C1', memberId: 'U3', memberIsSelf: true },
    r4: { channelId: 'C2', memberId: 'U4' },
  };
  assert.deepEqual(createTypingSelector(true)(records, 'C1'), ['U1', 'U2']);
  assert.deepEqual(createTypingSelector(false)(records, 'C1'), ['U1']);
  assert.deepEqual(createTypingSelector(true)(records, 'C3'), undefined);
});

test('someone typing only in a thread doesn’t mark the channel by default', () => {
  const byDefault = resolveSettings(settings, defaultEnabled, undefined).includeThreads === true;
  const optedIn = resolveSettings(settings, defaultEnabled, { includeThreads: true }).includeThreads === true;
  const records = {
    r5: { channelId: 'C1', memberId: 'U1', threadTs: '1.0' },
    r6: { channelId: 'C2', memberId: 'U2', threadTs: '2.0' },
    r7: { channelId: 'C2', memberId: 'U3' },
  };
  assert.deepEqual(createTypingSelector(byDefault)(records, 'C1'), undefined);
  assert.deepEqual(createTypingSelector(byDefault)(records, 'C2'), ['U3']);
  assert.deepEqual(createTypingSelector(optedIn)(records, 'C1'), ['U1']);
});

test('typingSentence uses Slack’s sentences and folds the rest into "N others"', () => {
  const fill = (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)[^}]*\}/g, (_, key) => String(values[key]));
  const today = (_: string, { count }: Record<string, unknown> = {}) => `${count} other${count === 1 ? '' : 's'}`;
  assert.equal(typingSentence(['Ada'], fill, today), 'Ada is typing');
  assert.equal(typingSentence(['Ada', 'Bob'], fill, today), 'Ada and Bob are typing');
  assert.equal(typingSentence(['Ada', 'Bob', 'Cy', 'Dee'], fill, today), 'Ada, Bob, Cy and Dee are typing');
  assert.equal(typingSentence(['Ada', 'Bob', 'Cy', 'Dee', 'Eve'], fill, today), 'Ada, Bob, Cy and 2 others are typing');
});

test('showTypingIn leaves rows Slack already marks as typing to Slack', () => {
  assert.equal(showTypingIn({}, true, false), true);
  assert.equal(showTypingIn({ isTyping: true }, true, true), false);
  assert.equal(showTypingIn({ isSelected: true }, false, false), false);
  assert.equal(showTypingIn({ isMuted: true }, true, false), false);
  assert.equal(showTypingIn({ isMuted: true }, true, true), true);
  assert.equal(showTypingIn(null, true, true), false);
});

test('sidebar rows share one scan until typing changes', () => {
  let reads = 0;
  const typing = {
    get first() {
      reads++;
      return { channelId: 'C1', memberId: 'U1' };
    },
    second: { channelId: 'C2', memberId: 'U2' },
  };
  const select = createTypingSelector(true);
  const first = select(typing, 'C1');
  assert.deepEqual(first, ['U1']);
  assert.deepEqual(select(typing, 'C2'), ['U2']);
  assert.equal(select(typing, 'C1'), first);
  assert.equal(reads, 1);
  assert.equal(select({}, 'C1'), undefined);
  assert.equal(select(typing, 'C1'), first);
  assert.equal(reads, 1);
  assert.equal(select(undefined, 'C1'), undefined);
});
