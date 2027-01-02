import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { callEvents, captionsChange, headcount, SETTLE_MS } from '../callEvents.ts';
import { IDLE_CALL, type CallState } from '../huddleCall.ts';
import type { VideoTile } from '../media/mediaSession.ts';

const CONNECTED: CallState = {
  ...IDLE_CALL,
  status: 'connected',
  roomId: 'R1',
  channelId: 'C1',
  localUserId: 'U_ME',
  attendees: [{ attendeeId: 'a1', userId: 'U_ADA' }],
  connectedAt: 0,
  participants: ['U_ME', 'U_ADA'],
};
const LATER = SETTLE_MS + 1;
const share = (userId: string): VideoTile => ({ tileId: 1, userId, isLocal: false, isContent: true });
const summary = (events: ReturnType<typeof callEvents>) =>
  events.map(({ type, userId, detail }) => [type, userId, detail].filter(Boolean).join(' '));

describe('callEvents', () => {
  it('reports you joining and leaving', () => {
    assert.deepEqual(summary(callEvents(IDLE_CALL, CONNECTED, 0)), ['joined U_ME']);
    assert.deepEqual(summary(callEvents(CONNECTED, IDLE_CALL, LATER)), ['left U_ME']);
  });

  it('doesn’t announce who was already there when you connected', () => {
    const next = { ...CONNECTED, participants: [...CONNECTED.participants, 'U_BOB'], tiles: [share('U_ADA')] };
    assert.deepEqual(callEvents(CONNECTED, next, SETTLE_MS - 1), []);
  });

  it('reports people joining, leaving, sharing and raising hands', () => {
    let previous = CONNECTED;
    const step = (change: Partial<CallState>) => {
      const next = { ...previous, ...change };
      const events = summary(callEvents(previous, next, LATER));
      previous = next;
      return events;
    };
    assert.deepEqual(step({ participants: ['U_ME', 'U_ADA', 'U_BOB'] }), ['joined U_BOB']);
    assert.deepEqual(step({ tiles: [share('U_BOB')] }), ['screen-share-started U_BOB']);
    assert.deepEqual(step({ raisedHands: new Set(['a1']) }), ['hand-raised U_ADA']);
    assert.deepEqual(step({ raisedHands: new Set() }), ['hand-lowered U_ADA']);
    assert.deepEqual(step({ raisedHands: new Set(['a1']) }), ['hand-raised U_ADA']);
    assert.deepEqual(step({ participants: ['U_ME', 'U_BOB'], raisedHands: new Set() }), ['left U_ADA']);
    assert.deepEqual(step({ tiles: [] }), ['screen-share-stopped U_BOB']);
  });

  it('tells a dropped connection from leaving', () => {
    const ada = { attendeeId: 'a1', userId: 'U_ADA', index: 1 };
    const gone = { ...CONNECTED, attendees: [], participants: ['U_ME'] };
    const dropped = { ...gone, dropped: [ada] };
    const events = (from: CallState, to: CallState) => summary(callEvents(from, to, LATER));
    assert.deepEqual(events(CONNECTED, dropped), ['connection-lost U_ADA']);
    assert.deepEqual(events(dropped, CONNECTED), ['connection-restored U_ADA']);
    assert.deepEqual(events(dropped, gone), ['left U_ADA']);
    assert.deepEqual([headcount(CONNECTED), headcount(dropped), headcount(gone)], [2, 2, 1]);
    // Still here on another device.
    assert.deepEqual(events(CONNECTED, { ...CONNECTED, dropped: [ada] }), []);
  });

  it('reports a caption language change, but leaves captions starting and stopping to captionsChange', () => {
    let previous = CONNECTED;
    const step = (change: Partial<CallState>) => {
      const next = { ...previous, ...change };
      const events = summary(callEvents(previous, next, LATER));
      previous = next;
      return events;
    };
    assert.deepEqual(step({ transcribing: true, captionLanguage: 'en-US' }), []);
    assert.deepEqual(step({ captionLanguage: 'de-DE' }), ['language-changed de-DE']);
    assert.deepEqual(step({ transcribing: false }), []);
  });
});

describe('captionsChange', () => {
  it('says captions started or stopped only when that differs from what was last said', () => {
    const on = { ...CONNECTED, transcribing: true, captionLanguage: 'en-US' };
    assert.deepEqual(captionsChange(false, on), { type: 'captions-started', userId: '', detail: 'en-US' });
    assert.equal(captionsChange(true, on), null);
    assert.deepEqual(captionsChange(true, { ...CONNECTED, transcriptionFailure: 'Quota' }), {
      type: 'captions-stopped',
      userId: '',
      detail: 'Quota',
    });
    assert.equal(captionsChange(false, CONNECTED), null);
  });

  it('says nothing once you have left', () => {
    assert.equal(captionsChange(false, { ...IDLE_CALL, transcribing: true }), null);
  });

  it('reports your connection dropping and coming back', () => {
    const dropped = { ...CONNECTED, reconnecting: true };
    assert.deepEqual(summary(callEvents(CONNECTED, dropped, LATER)), ['reconnecting']);
    assert.deepEqual(summary(callEvents(dropped, CONNECTED, LATER)), ['reconnected']);
  });

  it('ignores who’s talking or muted', () => {
    const talking = { ...CONNECTED, speaking: new Set(['U_ADA']), mutedUsers: new Set(['U_ME']) };
    assert.deepEqual(callEvents(CONNECTED, talking, LATER), []);
  });
});
