import type { CallState } from './huddleCall.ts';
import type { CallEventType } from './transcript.ts';

export interface CallEvent {
  type: CallEventType;
  userId: string;
  detail: string;
}

/**
 * Chime announces everyone already in the huddle (and already sharing, or with
 * a hand up) in the first moments after you connect; those aren't news.
 */
export const SETTLE_MS = 4000;

type EventState = Pick<
  CallState,
  | 'status'
  | 'roomId'
  | 'localUserId'
  | 'connectedAt'
  | 'participants'
  | 'tiles'
  | 'attendees'
  | 'dropped'
  | 'localAttendeeId'
  | 'raisedHands'
  | 'transcribing'
  | 'captionLanguage'
  | 'transcriptionFailure'
  | 'reconnecting'
>;

const sharers = (state: EventState) =>
  new Set(state.tiles.filter((tile) => tile.isContent && tile.userId).map((tile) => tile.userId!));

/** People with no connection left, who may still come back. */
const droppedUsers = ({ dropped, participants }: Pick<EventState, 'dropped' | 'participants'>) =>
  new Set(dropped.map(({ userId }) => userId).filter((userId) => !participants.includes(userId)));

/** How many people are in the huddle, counting anyone who may still come back. */
export const headcount = (state: Pick<EventState, 'dropped' | 'participants'>) =>
  state.participants.length + droppedUsers(state).size;

function changes<T>(before: Iterable<T>, after: Iterable<T>): { added: T[]; removed: T[] } {
  const was = new Set(before);
  const is = new Set(after);
  return { added: [...is].filter((value) => !was.has(value)), removed: [...was].filter((value) => !is.has(value)) };
}

/** What happened in the huddle between two call states, for its transcript. */
export function callEvents(previous: EventState, next: EventState, now: number): CallEvent[] {
  const event = (type: CallEventType, userId = '', detail = ''): CallEvent => ({ type, userId, detail });
  const wasIn = previous.status === 'connected';
  const isIn = next.status === 'connected';
  if (!wasIn && isIn) return [event('joined', next.localUserId)];
  if (wasIn && !isIn) return [event('left', previous.localUserId)];
  if (!isIn || previous.roomId !== next.roomId) return [];

  // Speaking and mute changes arrive many times a second and are never events.
  if (
    previous.participants === next.participants &&
    previous.dropped === next.dropped &&
    previous.tiles === next.tiles &&
    previous.raisedHands === next.raisedHands &&
    previous.transcribing === next.transcribing &&
    previous.captionLanguage === next.captionLanguage &&
    previous.reconnecting === next.reconnecting
  )
    return [];

  const settled = now - next.connectedAt >= SETTLE_MS;
  const events: CallEvent[] = [];
  const wasDropped = droppedUsers(previous);
  const isDropped = droppedUsers(next);
  const people = changes(
    new Set([...previous.participants, ...wasDropped]),
    new Set([...next.participants, ...isDropped]),
  );
  if (settled) for (const userId of people.added) if (userId !== next.localUserId) events.push(event('joined', userId));
  for (const userId of people.removed) if (userId !== next.localUserId) events.push(event('left', userId));
  const connections = changes(wasDropped, isDropped);
  for (const userId of connections.added) events.push(event('connection-lost', userId));
  for (const userId of connections.removed)
    if (next.participants.includes(userId)) events.push(event('connection-restored', userId));

  const sharing = changes(sharers(previous), sharers(next));
  if (settled) for (const userId of sharing.added) events.push(event('screen-share-started', userId));
  for (const userId of sharing.removed) events.push(event('screen-share-stopped', userId));

  const owner = (id: string) =>
    id === next.localAttendeeId ? next.localUserId : next.attendees.find((a) => a.attendeeId === id)?.userId;
  const hands = changes(previous.raisedHands, next.raisedHands);
  if (settled)
    for (const id of hands.added) {
      const userId = owner(id);
      if (userId) events.push(event('hand-raised', userId));
    }
  for (const id of hands.removed) {
    const userId = owner(id);
    if (userId && next.participants.includes(userId)) events.push(event('hand-lowered', userId));
  }

  if (
    previous.transcribing &&
    next.transcribing &&
    previous.captionLanguage &&
    next.captionLanguage &&
    previous.captionLanguage !== next.captionLanguage
  )
    events.push(event('language-changed', '', next.captionLanguage));

  if (!previous.reconnecting && next.reconnecting) events.push(event('reconnecting'));
  else if (previous.reconnecting && !next.reconnecting) events.push(event('reconnected'));
  return events;
}

/**
 * Chime replays a huddle's earlier caption starts and stops in one burst when
 * you join, so captions turning on or off is only news once it has held still.
 */
export const CAPTIONS_SETTLE_MS = 1500;

/** Captions starting or stopping, against what the transcript last said about them. */
export function captionsChange(announced: boolean, state: EventState): CallEvent | null {
  if (state.status !== 'connected' || state.transcribing === announced) return null;
  return state.transcribing
    ? { type: 'captions-started', userId: '', detail: state.captionLanguage }
    : { type: 'captions-stopped', userId: '', detail: state.transcriptionFailure };
}
