import assert from 'node:assert/strict';
import { it } from 'node:test';
import { isGif } from '../../media/giphy.ts';
import { encodePeerMessage, decodePeerMessage, peerChannel } from '../../media/peer.ts';

it('matches Slack’s mute request and standard reaction field numbers', () => {
  const data = encodePeerMessage('A', { kind: 'mute', target: 'B' });
  assert.deepEqual([...data], [82, 3, 10, 1, 66, 34, 1, 65]);
  assert.deepEqual(decodePeerMessage(data, 'A'), { kind: 'mute', target: 'B' });
  assert.equal(decodePeerMessage(data, 'X'), undefined);
  assert.equal(decodePeerMessage(data.slice(0, -1), 'A'), undefined);
  assert.deepEqual(decodePeerMessage(new Uint8Array([10, 5, 10, 1, 43, 16, 2]), 'A'), { kind: 'emoji', value: '+' });
});
it('ignores untrusted image sources', () => {
  for (const url of [
    'https://media.giphy.com.bad.org/a',
    'https://foo@media.giphy.com/a',
    'http://media.giphy.com',
    'data:text/plain,example',
  ])
    assert.equal(isGif(url), false);
  const gif = { kind: 'gif', value: 'https://media1.giphy.com/media/giphy.gif' } as const;
  assert.deepEqual(decodePeerMessage(encodePeerMessage('A', gif), 'A'), gif);
});
it('uses Chime metadata, filters other targets and throttles mute requests', () => {
  type Channel = Parameters<typeof peerChannel>[0];
  type Receive = Parameters<Channel['realtimeSubscribeToReceiveDataMessage']>[1];
  let receive: Receive = () => {};
  const users: string[] = [];
  const channel = peerChannel(
    {
      realtimeSubscribeToReceiveDataMessage(topic, cb) {
        assert.equal(topic, 'data-channel');
        receive = cb;
      },
      realtimeUnsubscribeFromReceiveDataMessage() {},
      realtimeSendDataMessage() {},
    },
    'A',
    (e) => users.push(e.userId),
  );
  const send = (sender: string, target: string, throttled = false) =>
    receive({
      senderAttendeeId: sender,
      senderExternalUserId: 'U123',
      throttled,
      data: encodePeerMessage(sender, { kind: 'mute', target }),
    } as Parameters<Receive>[0]);
  send('A', 'A');
  send('B', 'C');
  send('B#content', 'A');
  send('B', 'A', true);
  assert.deepEqual(users, []);
  send('B', 'A');
  send('B', 'A');
  channel.stop();
  send('D', 'A');
  assert.deepEqual(users, ['U123']);
});
