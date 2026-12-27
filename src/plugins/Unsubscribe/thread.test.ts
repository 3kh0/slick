import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composerThreadKey, parseThreadKey, subscriptionState, threadKey } from './thread.ts';

const channelId = 'C0BMFNBG1FU';
const threadTs = '1798379042.393699';

test('composerThreadKey returns a key only for valid thread composers', () => {
  assert.equal(composerThreadKey(channelId, threadTs), `${channelId}-${threadTs}`);
  assert.equal(composerThreadKey(channelId), undefined);
  assert.equal(composerThreadKey(undefined, threadTs), undefined);
  assert.equal(composerThreadKey('', threadTs), undefined);
  assert.equal(composerThreadKey(channelId, 'not-a-ts'), undefined);
});

test('parseThreadKey reads Slack thread keys and rejects junk', () => {
  assert.deepEqual(parseThreadKey(`${channelId}-${threadTs}`), { channelId, threadTs });
  assert.deepEqual(parseThreadKey(`C0-WITH-DASH-${threadTs}`), { channelId: 'C0-WITH-DASH', threadTs });
  assert.equal(parseThreadKey(channelId), undefined);
  assert.equal(parseThreadKey(`-${threadTs}`), undefined);
  assert.equal(parseThreadKey('C1-not-a-ts'), undefined);
  assert.equal(parseThreadKey(undefined), undefined);
});

test('subscriptionState reads threadSub even when ids live on the prototype', () => {
  const key = threadKey(channelId, threadTs);
  const threadSub = Object.create({
    [key]: { subscribed: true },
  });
  assert.equal(subscriptionState({ threadSub }, key), true);
  assert.equal(subscriptionState({ threadSub: { [key]: { subscribed: false } } }, key), false);
  assert.equal(
    subscriptionState({ threadSub: { [key]: { subscribed: 'yes' as unknown as boolean } } }, key),
    undefined,
  );
  assert.equal(subscriptionState({ threadSub: {} }, key), undefined);
  assert.equal(subscriptionState(undefined, key), undefined);
});
