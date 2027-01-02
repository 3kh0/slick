import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findHuddleThread, unreadReplies } from '../huddleThread.ts';

function fixture() {
  let call: { status: 'connected' | 'idle'; channelId: string; roomId: string } = {
    status: 'connected',
    channelId: 'C1',
    roomId: 'R1',
  };
  const actions: unknown[] = [];
  const dependencies = {
    getCall: () => call,
    getCachedThread: (_roomId: string): unknown => undefined,
    getRoom: async (roomId: string): Promise<unknown> => {
      actions.push(['info', roomId]);
      return { channels: ['C1'], canvas_thread_ts: '1234567890.000001' };
    },
  };
  return {
    dependencies,
    actions,
    setCall: (next: Partial<typeof call>) => {
      call = { ...call, ...next };
    },
  };
}

describe('findHuddleThread', () => {
  it('uses the original thread root when a huddle restarts', async () => {
    const f = fixture();
    f.dependencies.getRoom = async () => ({ thread_root_ts: '123.456', channels: ['C1'] });
    assert.deepEqual(await findHuddleThread(f.dependencies), { channelId: 'C1', threadTs: '123.456', roomId: 'R1' });
  });

  it('uses Slack’s cached huddle thread without an API call', async () => {
    const f = fixture();
    f.dependencies.getCachedThread = () => ({ channelId: 'D2', ts: '1234567890.000002' });
    assert.deepEqual(await findHuddleThread(f.dependencies), {
      channelId: 'D2',
      threadTs: '1234567890.000002',
      roomId: 'R1',
    });
    assert.deepEqual(f.actions, []);
  });

  it('looks up the room’s associated thread when the native huddle client has not cached it', async () => {
    const f = fixture();
    assert.deepEqual(await findHuddleThread(f.dependencies), {
      channelId: 'C1',
      threadTs: '1234567890.000001',
      roomId: 'R1',
    });
    assert.deepEqual(f.actions, [['info', 'R1']]);
  });

  it('finds nothing outside a connected call', async () => {
    const f = fixture();
    f.setCall({ status: 'idle', roomId: '' });
    assert.equal(await findHuddleThread(f.dependencies), null);
    assert.deepEqual(f.actions, []);
  });

  it('drops the result when the call changes during lookup', async () => {
    const f = fixture();
    const getRoom = f.dependencies.getRoom;
    f.dependencies.getRoom = async (id) => {
      const room = await getRoom(id);
      f.setCall({ roomId: 'R2' });
      return room;
    };
    assert.equal(await findHuddleThread(f.dependencies), null);
  });

  it('reports missing or placeholder threads instead of opening an unrelated conversation', async () => {
    for (const room of [{}, { canvas_thread_ts: '0000000000.000000' }]) {
      const f = fixture();
      f.dependencies.getRoom = async () => room;
      await assert.rejects(findHuddleThread(f.dependencies), /not available yet/);
    }
  });
});

describe('unreadReplies', () => {
  const thread = { channelId: 'C1', threadTs: '1.2', roomId: 'R1', open: false, seenReplies: 3 };

  it('counts replies posted since the pane was closed', () => {
    assert.equal(unreadReplies(thread, 5), 2);
  });

  it('shows nothing while the pane is open, before it has been seen, or without a count', () => {
    assert.equal(unreadReplies({ ...thread, open: true }, 5), 0);
    assert.equal(unreadReplies({ ...thread, seenReplies: null }, 5), 0);
    assert.equal(unreadReplies(thread, undefined), 0);
    assert.equal(unreadReplies(null, 5), 0);
  });

  it('ignores deleted replies', () => {
    assert.equal(unreadReplies(thread, 1), 0);
  });
});
