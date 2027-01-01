import assert from 'node:assert/strict';
import { it } from 'node:test';
import { mixPlayback, playbackApps, playbackStreams } from '../../linuxAudio.ts';

function playback(index: number, name: string, pid: number) {
  return {
    index,
    mute: false,
    corked: false,
    properties: {
      'application.name': name,
      'application.process.binary': 'player',
      'application.process.id': String(pid),
    },
  };
}

it('excludes Slick processes, Slack and unidentified streams from desktop and app capture', () => {
  const apps = playbackApps(
    [
      playback(1, 'Browser', 25),
      playback(2, 'Slack', 26),
      playback(3, 'Slick', 27),
      playback(4, 'Game', 0),
      playback(5, 'Music', 31),
      playback(0xffffffff, 'Invalid', 32),
    ],
    new Set([25]),
  );
  assert.deepEqual([...apps.values()], [{ label: 'Music', streams: [5] }]);
});

it('matches native PipeWire streams by client serial and excludes the huddle client', () => {
  const input = (index: number, client: number) => ({
    index,
    client,
    mute: false,
    corked: false,
    properties: { 'application.name': 'Player', 'node.name': 'player' },
  });
  const owner = (serial: number, pid: number) => ({
    type: 'PipeWire:Interface:Client',
    info: { props: { 'object.serial': serial, 'pipewire.sec.pid': pid } },
  });
  const apps = playbackApps([input(1, 101), input(2, 102), input(3, 103)], new Set([25]), [
    owner(101, 25),
    owner(102, 26),
  ]);
  assert.deepEqual([...apps.values()], [{ label: 'Player', streams: [2] }]);
});

it('groups multiple playback processes, skipping muted and suspended streams and preserving the app on restart', () => {
  const group = playbackApps(
    [
      playback(1, 'Player', 21),
      playback(2, 'Player', 22),
      { ...playback(3, 'Player', 23), mute: true },
      { ...playback(4, 'Player', 24), corked: true },
    ],
    new Set<number>(),
  );
  const [id] = group.keys();
  assert.deepEqual(group.get(id)?.streams, [1, 2]);
  assert.deepEqual(playbackApps([playback(7, 'Player', 30)], new Set<number>()).get(id)?.streams, [7]);
  assert.equal(playbackApps([playback(7, 'Other', 30)], new Set<number>()).get(id), undefined);
});

it('mixes 20 ms of mono playback, clips peaks, keeps partial frames and emits silence without a match', () => {
  const pcm = (samples: number[]) => Buffer.from(new Float32Array(samples).buffer);
  const a = Array.from({ length: 960 }, () => 0.25);
  const b = Array.from({ length: 960 }, () => 0.5);
  a[1] = b[1] = -1;
  a[2] = 1;
  const partial = pcm([0.25]);
  const queue = new Map([
    [1, pcm([...a, 0.25])],
    [2, pcm(b)],
    [3, partial],
  ]);
  const frame = new Float32Array(mixPlayback(queue).buffer);
  assert.equal(frame.length, 960);
  assert.deepEqual(Array.from(frame.slice(0, 3)), [0.75, -1, 1]);
  assert.deepEqual(queue.get(1), partial);
  assert.equal(queue.get(2)?.length, 0);
  assert.deepEqual(queue.get(3), partial);
  assert.ok(mixPlayback(queue).every((byte) => byte === 0));
});

it('only mixes the desktop when explicitly selected, even if the chosen app is missing on resume', () => {
  const music = playback(1, 'Music', 21);
  const other = playback(2, 'Browser', 22);
  const apps = playbackApps([music, other], new Set());
  const [selected] = apps.keys();
  assert.deepEqual(playbackStreams(apps, selected), [1]);
  assert.deepEqual(playbackStreams(playbackApps([other], new Set()), selected), []);
  assert.deepEqual(playbackStreams(playbackApps([other, music], new Set()), selected), [1]);
  assert.deepEqual(playbackStreams(apps, ''), [1, 2]);
});
