import { describe, it } from 'node:test';
import { createParticipantTracker } from '../../media/mediaSession.ts';
import { expect, mockFn } from '../expect.ts';

describe('createParticipantTracker', () => {
  it('lists attendees in join order and reports only changes', () => {
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    tracker.update('a1', 'U1', true);
    tracker.update('a2', 'U2', true);
    tracker.update('a2', 'U2', true);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith([
      { attendeeId: 'a1', userId: 'U1' },
      { attendeeId: 'a2', userId: 'U2' },
    ]);
    tracker.update('a1', 'U1', false);
    expect(onChange).toHaveBeenLastCalledWith([{ attendeeId: 'a2', userId: 'U2' }]);
  });

  it('lists someone once per device, as Slack does', () => {
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    tracker.update('phone', 'U1', true);
    tracker.update('laptop', 'U1', true);
    expect(onChange).toHaveBeenLastCalledWith([
      { attendeeId: 'phone', userId: 'U1' },
      { attendeeId: 'laptop', userId: 'U1' },
    ]);
    tracker.update('phone', 'U1', false);
    expect(onChange).toHaveBeenLastCalledWith([{ attendeeId: 'laptop', userId: 'U1' }]);
  });

  it('ignores screen-share attendees and leaves of unknown attendees', () => {
    const onChange = mockFn();
    const tracker = createParticipantTracker(onChange);
    tracker.update('a1#content', 'U1', true);
    tracker.update('zz', 'U9', false);
    expect(onChange).not.toHaveBeenCalled();
  });
});
