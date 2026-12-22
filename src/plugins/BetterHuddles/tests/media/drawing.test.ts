import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createAnnotations } from '../../annotations.ts';
import { IDLE_CALL, type CallState } from '../../huddleCall.ts';
import { createValueStore } from '../../valueStore.ts';
import type { DrawingMessage, Stroke } from '../../media/drawing.ts';
import { encodePeerMessage, decodePeerMessage } from '../../media/peer.ts';

const curve: Stroke = {
  type: 'new',
  segment: [
    [0, 0],
    [0.125, 0.25],
    [0.5, 0.5],
    [1, 1],
  ],
};
it('uses Slack peer fields for capability, source and normalized Bézier segments', () => {
  assert.deepEqual([...encodePeerMessage('A', { kind: 'capability', enabled: true })], [42, 2, 8, 1, 34, 1, 65]);
  assert.deepEqual(
    [...encodePeerMessage('A', { kind: 'drawing', target: 'B', stroke: { type: 'end' } })],
    [18, 5, 8, 3, 34, 1, 66, 34, 1, 65],
  );
  const strokes: Stroke[] = [
    curve,
    { ...curve, type: 'edit' },
    { type: 'hue', hue: 255 },
    { type: 'position', point: [0.375, 1] },
    { type: 'end' },
  ];
  const messages: DrawingMessage[] = [
    { kind: 'source', source: 'desktop:window' },
    { kind: 'capability', enabled: false },
    ...strokes.map((stroke) => ({ kind: 'drawing' as const, target: 'B', stroke })),
  ];
  for (const message of messages) {
    const packet = encodePeerMessage('A', message);
    assert.deepEqual(decodePeerMessage(packet, 'A'), message);
    assert.equal(decodePeerMessage(packet, 'C'), undefined);
  }
  for (const x of [NaN, Infinity, -5]) {
    assert.equal(
      decodePeerMessage(
        encodePeerMessage('A', { kind: 'drawing', target: 'B', stroke: { type: 'position', point: [x, 1] } }),
        'A',
      ),
      undefined,
    );
  }
});
it('advertises only opted-in shares, handles late arrivals and revokes access on stop', () => {
  const state = createValueStore<CallState>({ ...IDLE_CALL, status: 'connected', localAttendeeId: 'A' });
  const sent: DrawingMessage[] = [];
  const drawing = createAnnotations(state, (m) => sent.push(m));
  let lines = 0;
  drawing.subscribe(() => lines++);
  const stroke: DrawingMessage = { kind: 'drawing', target: 'A', stroke: curve };
  state.update((s) => ({ ...s, screenSharing: true }));
  drawing.receive('B', stroke);
  assert.equal(lines, 0);
  assert.equal(sent.length, 0);
  drawing.host(true, 'desktop:window');
  const enabled = [
    { kind: 'capability', enabled: true },
    { kind: 'source', source: 'desktop:window' },
  ];
  assert.deepEqual(sent, enabled);
  state.update((s) => ({ ...s, attendees: [{ userId: 'U001', attendeeId: 'B' }] }));
  assert.deepEqual(sent, [...enabled, ...enabled]);
  drawing.receive('B', stroke);
  assert.equal(lines, 1);
  drawing.pen.set(true);
  state.update((s) => ({ ...s, screenSharing: false }));
  drawing.receive('B', stroke);
  assert.equal(lines, 1);
  assert.equal(drawing.pen.get(), false);
  assert.deepEqual(sent.at(-1), { kind: 'capability', enabled: false });
});
it('only draws on a live share belonging to the specific device that advertised support', () => {
  const state = createValueStore<CallState>({
    ...IDLE_CALL,
    status: 'connected',
    localAttendeeId: 'A',
    tiles: [{ attendeeId: 'B', userId: 'U001', tileId: 1, isContent: true, isLocal: false }],
  });
  const sent: DrawingMessage[] = [];
  const drawing = createAnnotations(state, (m) => sent.push(m));
  drawing.receive('C', { kind: 'capability', enabled: true });
  drawing.stroke('B', curve);
  drawing.stroke('C', curve);
  assert.equal(sent.length, 0);
  drawing.receive('B', { kind: 'capability', enabled: true });
  drawing.stroke('B', curve);
  assert.equal(sent.length, 1);
  state.update((s) => ({ ...s, tiles: [] }));
  assert.ok(!drawing.allowed.get().has('B'));
  state.set(IDLE_CALL);
  assert.equal(drawing.allowed.get().size, 0);
});
