import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composerThread, openThreadForChannel, parseThreadId, subscriptionState, threadKey } from './thread.ts';

const channelId = 'C0BMFNBG1FU';
const threadTs = '1798379042.393699';

test('parseThreadId reads Slack thread keys and rejects junk', () => {
  assert.deepEqual(parseThreadId(`${channelId}-${threadTs}`), { channelId, threadTs });
  assert.equal(parseThreadId(channelId), undefined);
  assert.equal(parseThreadId('C1-not-a-ts'), undefined);
  assert.equal(parseThreadId(undefined), undefined);
});

test('composerThread prefers the composer thread, then an open thread in the same channel', () => {
  const view = Object.create({
    'v2::main::home::secondary': { params: { threadId: `${channelId}-${threadTs}` } },
    'v2::main::home::primary': { id: channelId },
  });
  assert.deepEqual(composerThread({ view }, channelId, threadTs), { channelId, threadTs });
  assert.deepEqual(composerThread({ view }, channelId), { channelId, threadTs });
  assert.equal(composerThread({ view }, 'C0OTHER001'), undefined);
  assert.equal(openThreadForChannel({ view: {} }, channelId), undefined);
});

test('subscriptionState reads threadSub even when ids live on the prototype', () => {
  const threadSub = Object.create({
    [threadKey(channelId, threadTs)]: { subscribed: true },
  });
  assert.equal(subscriptionState({ threadSub }, { channelId, threadTs }), true);
  assert.equal(
    subscriptionState(
      { threadSub: { [threadKey(channelId, threadTs)]: { subscribed: false } } },
      { channelId, threadTs },
    ),
    false,
  );
  assert.equal(subscriptionState({ threadSub: {} }, { channelId, threadTs }), undefined);
});
