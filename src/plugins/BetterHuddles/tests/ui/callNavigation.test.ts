import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isHuddleShortcut,
  layoutAfterLeaving,
  railTabState,
  showsSidebarCard,
  type CallPlacement,
} from '../../ui/callNavigation.ts';

const docked = (inlineLayout: CallPlacement['inlineLayout'], status: CallPlacement['status'] = 'connected') => ({
  status,
  detached: false,
  inlineLayout,
});
const popped: CallPlacement = { status: 'connected', detached: true, inlineLayout: 'page' };

describe('railTabState', () => {
  it('is hidden outside a huddle', () => {
    assert.equal(railTabState(docked('page', 'idle')), 'hidden');
    assert.equal(railTabState(docked('page', 'failed')), 'hidden');
  });

  it('is selected only while the full call fills Slack', () => {
    assert.equal(railTabState(docked('page', 'joining')), 'selected');
    assert.equal(railTabState(docked('window')), 'shown');
    assert.equal(railTabState(docked('minimized')), 'shown');
    assert.equal(railTabState(popped), 'shown');
  });
});

describe('showsSidebarCard', () => {
  it('shows while the call is hidden or popped out', () => {
    assert.equal(showsSidebarCard(docked('minimized')), true);
    assert.equal(showsSidebarCard(popped), true);
  });

  it('hides beside the full call, picture in picture, and outside a huddle', () => {
    assert.equal(showsSidebarCard(docked('page')), false);
    assert.equal(showsSidebarCard(docked('window')), false);
    assert.equal(showsSidebarCard(docked('minimized', 'idle')), false);
  });
});

describe('layoutAfterLeaving', () => {
  it('tucks the full call into the sidebar card', () => {
    assert.equal(layoutAfterLeaving(docked('page')), 'minimized');
  });

  it('leaves picture in picture, popped-out calls and idle layouts alone', () => {
    assert.equal(layoutAfterLeaving(docked('window')), 'window');
    assert.equal(layoutAfterLeaving(popped), 'page');
    assert.equal(layoutAfterLeaving(docked('page', 'idle')), 'page');
  });
});

describe('isHuddleShortcut', () => {
  const key = (change: Partial<Parameters<typeof isHuddleShortcut>[0]> = {}) => ({
    key: 'h',
    code: 'KeyH',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...change,
  });

  it('is Control-H only', () => {
    assert.equal(isHuddleShortcut(key()), true);
    assert.equal(isHuddleShortcut(key({ code: 'KeyJ', key: 'H' })), true);
    assert.equal(isHuddleShortcut(key({ ctrlKey: false })), false);
    assert.equal(isHuddleShortcut(key({ metaKey: true })), false);
    assert.equal(isHuddleShortcut(key({ shiftKey: true })), false);
    assert.equal(isHuddleShortcut(key({ altKey: true })), false);
    assert.equal(isHuddleShortcut(key({ key: '1', code: 'Digit1' })), false);
  });
});
