import { describe, it } from 'node:test';
import { createParticipantTracker, DROPPED_GRACE_MS } from '../../media/mediaSession.ts';
import { expect, mockFn } from '../expect.ts';

describe('createParticipantTracker', () => {
  it('lists attendees in join order and reports only changes', () => {
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    tracker.update('a1', 'U1', true);
    tracker.update('a2', 'U2', true);
    tracker.update('a2', 'U2', true);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(
      [
        { attendeeId: 'a1', userId: 'U1' },
        { attendeeId: 'a2', userId: 'U2' },
      ],
      [],
    );
    tracker.update('a1', 'U1', false);
    expect(onChange).toHaveBeenLastCalledWith([{ attendeeId: 'a2', userId: 'U2' }], []);
  });

  it('lists someone once per device, as Slack does', () => {
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    tracker.update('phone', 'U1', true);
    tracker.update('laptop', 'U1', true);
    expect(onChange).toHaveBeenLastCalledWith(
      [
        { attendeeId: 'phone', userId: 'U1' },
        { attendeeId: 'laptop', userId: 'U1' },
      ],
      [],
    );
    tracker.update('phone', 'U1', false);
    expect(onChange).toHaveBeenLastCalledWith([{ attendeeId: 'laptop', userId: 'U1' }], []);
  });

  it('keeps the place of someone who drops until they rejoin, leave or run out of time', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    const bob = { attendeeId: 'b', userId: 'B' };
    for (const id of ['a', 'b']) tracker.update(id, id.toUpperCase(), true);
    const dropA = (id: string) => {
      tracker.update(id, 'A', false, true);
      expect(onChange).toHaveBeenLastCalledWith([bob], [{ attendeeId: id, userId: 'A', index: 0 }]);
    };
    dropA('a');
    tracker.update('a2', 'A', true);
    expect(onChange).toHaveBeenLastCalledWith([{ attendeeId: 'a2', userId: 'A' }, bob], []);
    t.mock.timers.tick(DROPPED_GRACE_MS * 2);
    expect(onChange).toHaveBeenLastCalledWith([{ attendeeId: 'a2', userId: 'A' }, bob], []);
    dropA('a2');
    tracker.update('a2', 'A', false);
    expect(onChange).toHaveBeenLastCalledWith([bob], []);
    tracker.update('b', 'B', false, true);
    t.mock.timers.tick(DROPPED_GRACE_MS);
    expect(onChange).toHaveBeenLastCalledWith([], []);
  });

  it('ignores screen-share attendees and leaves of unknown attendees', () => {
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    tracker.update('a1#content', 'U1', true);
    tracker.update('zz', 'U9', false);
    expect(onChange).not.toHaveBeenCalled();
  });
});
