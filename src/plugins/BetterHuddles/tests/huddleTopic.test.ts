import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HUDDLE_TOPIC_MAX_LENGTH, roomTopic, setHuddleTopic } from '../huddleTopic.ts';

type Status = 'idle' | 'joining' | 'connected' | 'failed';

function fixture() {
  let call: { status: Status; roomId: string } = { status: 'connected', roomId: 'R1' };
  const renames: unknown[] = [];
  return {
    renames,
    getCall: () => call,
    setCall: (next: typeof call) => {
      call = next;
    },
    rename: async (args: { roomId: string; topic: string }) => {
      renames.push(args);
    },
  };
}

describe('roomTopic', () => {
  it('reads the topic from the room’s name', () => {
    assert.equal(roomTopic({ id: 'R1', name: 'Planning the launch' }), 'Planning the launch');
    assert.equal(roomTopic({ name: '  Spaced out  ' }), 'Spaced out');
  });

  it('treats a missing or malformed name as no topic', () => {
    for (const room of [undefined, null, 'R1', {}, { name: 42 }, { name: '   ' }]) assert.equal(roomTopic(room), '');
  });
});

describe('setHuddleTopic', () => {
  it('renames the current room with the trimmed topic', async () => {
    const f = fixture();
    const topic = await setHuddleTopic({ getCall: f.getCall, roomId: 'R1', topic: '  Planning  ', rename: f.rename });
    assert.equal(topic, 'Planning');
    assert.deepEqual(f.renames, [{ roomId: 'R1', topic: 'Planning' }]);
  });

  it('accepts a topic of exactly the maximum length', async () => {
    const f = fixture();
    const longest = 'a'.repeat(HUDDLE_TOPIC_MAX_LENGTH);
    await setHuddleTopic({ getCall: f.getCall, roomId: 'R1', topic: longest, rename: f.rename });
    assert.deepEqual(f.renames, [{ roomId: 'R1', topic: longest }]);
  });

  it('clears a topic with an empty name', async () => {
    const f = fixture();
    await setHuddleTopic({ getCall: f.getCall, roomId: 'R1', topic: '   ', rename: f.rename });
    assert.deepEqual(f.renames, [{ roomId: 'R1', topic: '' }]);
  });

  it('rejects overlong topics without calling Slack', async () => {
    const f = fixture();
    await assert.rejects(
      setHuddleTopic({
        getCall: f.getCall,
        roomId: 'R1',
        topic: 'a'.repeat(HUDDLE_TOPIC_MAX_LENGTH + 1),
        rename: f.rename,
      }),
      /at most 250 characters/,
    );
    assert.deepEqual(f.renames, []);
  });

  it('does not rename a huddle you are no longer in', async () => {
    for (const call of [
      { status: 'connected' as const, roomId: 'R2' },
      { status: 'joining' as const, roomId: 'R1' },
      { status: 'idle' as const, roomId: '' },
    ]) {
      const f = fixture();
      f.setCall(call);
      await assert.rejects(
        setHuddleTopic({ getCall: f.getCall, roomId: 'R1', topic: 'Planning', rename: f.rename }),
        /huddle has ended/,
      );
      assert.deepEqual(f.renames, []);
    }
    const f = fixture();
    await assert.rejects(
      setHuddleTopic({ getCall: f.getCall, roomId: '', topic: 'Planning', rename: f.rename }),
      /huddle has ended/,
    );
  });

  it('passes on Slack’s refusal', async () => {
    const f = fixture();
    await assert.rejects(
      setHuddleTopic({
        getCall: f.getCall,
        roomId: 'R1',
        topic: 'Planning',
        rename: async () => {
          throw new Error('Slack refused screenhero.rooms.rename: not_allowed');
        },
      }),
      /not_allowed/,
    );
  });
});
