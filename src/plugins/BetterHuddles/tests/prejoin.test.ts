import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  huddleParticipantKey,
  nextFocusIndex,
  pickAnchor,
  PLACEMENT_CHOICES,
  popoverPosition,
  routeChannelId,
  whoIsHere,
} from '../prejoin.ts';
import { settings } from '../meta.ts';
import { placementForLayout } from '../ui/callNavigation.ts';

const viewport = { width: 1280, height: 800 };
const size = { width: 300, height: 360 };
const button = { left: 1124, top: 51, width: 48, height: 28 };

describe('popoverPosition', () => {
  it('opens under the button, right edges lined up, with the arrow on the button', () => {
    const position = popoverPosition(button, size, viewport);
    assert.deepEqual(position, { kind: 'anchored', left: 872, top: 89, arrowLeft: 276 });
  });

  it("points the arrow at the button's icon when given one", () => {
    const icon = { left: 1124, top: 51, width: 28, height: 28 };
    const position = popoverPosition(button, size, viewport, icon);
    assert.equal(position.kind === 'anchored' && position.arrowLeft, 1138 - 872);
  });

  it('stays inside the window when the button is near an edge', () => {
    const position = popoverPosition({ left: 1260, top: 10, width: 40, height: 28 }, size, viewport);
    assert.equal(position.kind, 'anchored');
    if (position.kind !== 'anchored') return;
    assert.equal(position.left, viewport.width - 8 - size.width);
    assert.equal(position.arrowLeft, size.width - 18);
    const leftEdge = popoverPosition({ left: 0, top: 10, width: 20, height: 20 }, size, viewport);
    assert.equal(leftEdge.kind === 'anchored' && leftEdge.left, 8);
    assert.equal(leftEdge.kind === 'anchored' && leftEdge.arrowLeft, 18);
  });

  it('centers without a button, with a hidden or off-screen one, or without room', () => {
    assert.deepEqual(popoverPosition(null, size, viewport), { kind: 'centered' });
    assert.deepEqual(popoverPosition({ ...button, width: 0, height: 0 }, size, viewport), { kind: 'centered' });
    assert.deepEqual(popoverPosition({ ...button, left: -200 }, size, viewport), { kind: 'centered' });
    assert.deepEqual(popoverPosition({ ...button, top: 900 }, size, viewport), { kind: 'centered' });
    assert.deepEqual(popoverPosition(button, size, { width: 310, height: 800 }), { kind: 'centered' });
    assert.deepEqual(popoverPosition(button, size, { width: 1280, height: 400 }), { kind: 'centered' });
  });
});

describe('pickAnchor', () => {
  it('prefers the button that was clicked', () => {
    assert.equal(
      pickAnchor({ clicked: 'clicked', headerButton: 'header', viewChannelId: 'C2', channelId: 'C1' }),
      'clicked',
    );
  });

  it("uses the header's button for the conversation on screen (the keyboard shortcut)", () => {
    assert.equal(pickAnchor({ clicked: null, headerButton: 'header', viewChannelId: 'C1', channelId: 'C1' }), 'header');
  });

  it('has no anchor for another conversation (sidebar, links, notifications)', () => {
    assert.equal(pickAnchor({ clicked: null, headerButton: 'header', viewChannelId: 'C2', channelId: 'C1' }), null);
    assert.equal(pickAnchor({ clicked: null, headerButton: null, viewChannelId: 'C1', channelId: 'C1' }), null);
  });
});

describe('nextFocusIndex', () => {
  it('goes round with Tab, Shift-Tab and the arrow keys', () => {
    assert.equal(nextFocusIndex(0, 5, 'Tab'), 1);
    assert.equal(nextFocusIndex(4, 5, 'Tab'), 0);
    assert.equal(nextFocusIndex(0, 5, 'Tab', true), 4);
    assert.equal(nextFocusIndex(2, 5, 'ArrowDown'), 3);
    assert.equal(nextFocusIndex(2, 5, 'ArrowRight'), 3);
    assert.equal(nextFocusIndex(2, 5, 'ArrowUp'), 1);
    assert.equal(nextFocusIndex(0, 5, 'ArrowLeft'), 4);
  });

  it('starts from an end when focus is outside, and leaves other keys alone', () => {
    assert.equal(nextFocusIndex(-1, 5, 'Tab'), 0);
    assert.equal(nextFocusIndex(-1, 5, 'ArrowUp'), 4);
    assert.equal(nextFocusIndex(1, 5, 'Enter'), null);
    assert.equal(nextFocusIndex(1, 5, 'a'), null);
    assert.equal(nextFocusIndex(0, 0, 'Tab'), null);
  });
});

describe('PLACEMENT_CHOICES', () => {
  it('offers every "Open huddles as" option, in the same order', () => {
    assert.deepEqual(
      PLACEMENT_CHOICES.map((choice) => choice.layout),
      settings.layout.options.map((option) => option.value),
    );
  });

  it('puts each where the setting would', () => {
    assert.deepEqual(
      PLACEMENT_CHOICES.map((choice) => placementForLayout(choice.layout).surface),
      ['slack', 'slack', 'popout', 'pip'],
    );
  });
});

describe('whoIsHere', () => {
  it('names up to two people and counts the rest', () => {
    assert.equal(whoIsHere([]), '');
    assert.equal(whoIsHere(['Ada']), 'Ada is here');
    assert.equal(whoIsHere(['Ada', 'Grace']), 'Ada and Grace are here');
    assert.equal(whoIsHere(['Ada', 'Grace', 'Linus']), 'Ada, Grace and 1 other are here');
    assert.equal(whoIsHere(['Ada', 'Grace', 'U3', 'U4']), 'Ada, Grace and 2 others are here');
  });
});

describe('huddleParticipantKey', () => {
  const state = {
    huddles: { activeChannels: { C1: { channelId: 'C1', callId: 'R1' }, C2: null, C3: { callId: 'R3' } } },
    allCalls: {
      byId: {
        R1: { activeParticipants: [{ slackId: 'U1' }, { slackId: 'U2' }, { slackId: 'U1' }, { slackId: 'ME' }, {}] },
        R3: { hasEnded: true, activeParticipants: [{ slackId: 'U9' }] },
      },
    },
  };

  it("lists who's in the conversation's huddle, without you or repeats", () => {
    assert.equal(huddleParticipantKey(state, 'C1', 'ME'), 'U1,U2');
  });

  it('is empty without a running huddle', () => {
    assert.equal(huddleParticipantKey(state, 'C2'), '');
    assert.equal(huddleParticipantKey(state, 'C3'), '');
    assert.equal(huddleParticipantKey(state, 'C4'), '');
    assert.equal(huddleParticipantKey(undefined, 'C1'), '');
  });
});

describe('routeChannelId', () => {
  it("reads the conversation from Slack's route", () => {
    assert.equal(routeChannelId('/client/T0123/C0456'), 'C0456');
    assert.equal(routeChannelId('/client/E0123/D0456/thread/C1-1.2'), 'D0456');
    assert.equal(routeChannelId('/client/T0123/activity'), undefined);
    assert.equal(routeChannelId('/client/T0123'), undefined);
  });
});
