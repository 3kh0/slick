import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { coerceSetting } from '../../../../shared/settings.ts';
import { settings } from '../../meta.ts';
import {
  isHuddleShortcut,
  isMuteShortcut,
  releasesMuteShortcut,
  isLeaveShortcut,
  isSidebarShortcut,
  layoutAfterLeaving,
  nextSection,
  layoutForPlacement,
  placementForLayout,
  PLACEMENT_AFTER_CLOSE,
  railTabState,
  showsSidebarCard,
  type CallPlacement,
  type LayoutSetting,
} from '../../ui/callNavigation.ts';

const inSlack = (inlineLayout: CallPlacement['inlineLayout'], status: CallPlacement['status'] = 'connected') => ({
  status,
  surface: 'slack' as const,
  inlineLayout,
});
const popped: CallPlacement = { status: 'connected', surface: 'popout', inlineLayout: 'page' };
const pip: CallPlacement = { status: 'connected', surface: 'pip', inlineLayout: 'page' };

describe('the layout setting', () => {
  it('offers the three placements, with In Slack either full or minimized', () => {
    assert.deepEqual(
      settings.layout.options.map((option) => option.value),
      ['page', 'minimized', 'separate', 'pip'],
    );
    assert.equal(settings.layout.default, 'separate');
  });

  it('reads the retired in-Slack picture in picture as the picture-in-picture window', () => {
    assert.equal(coerceSetting(settings.layout, 'window'), 'pip');
    assert.equal(coerceSetting(settings.layout, 'pip'), 'pip');
    assert.equal(coerceSetting(settings.layout, 'nonsense'), 'separate');
  });
});

describe('placementForLayout', () => {
  it('starts a huddle where the setting says', () => {
    assert.deepEqual(placementForLayout('page'), { surface: 'slack', inlineLayout: 'page' });
    assert.deepEqual(placementForLayout('minimized'), { surface: 'slack', inlineLayout: 'minimized' });
    assert.deepEqual(placementForLayout('separate'), { surface: 'popout', inlineLayout: 'page' });
    assert.deepEqual(placementForLayout('pip'), { surface: 'pip', inlineLayout: 'page' });
  });

  it('round-trips through layoutForPlacement', () => {
    for (const layout of ['page', 'minimized', 'separate', 'pip'] as LayoutSetting[])
      assert.equal(layoutForPlacement(placementForLayout(layout)), layout);
  });

  it('remembers a moved call by its window, not by how it showed in Slack before', () => {
    assert.equal(layoutForPlacement({ surface: 'pip', inlineLayout: 'minimized' }), 'pip');
    assert.equal(layoutForPlacement({ surface: 'popout', inlineLayout: 'minimized' }), 'separate');
  });
});

describe('closing the call window', () => {
  it('brings the call into Slack as the sidebar card, with the rail tab shown but not selected', () => {
    const after: CallPlacement = { status: 'connected', ...PLACEMENT_AFTER_CLOSE };
    assert.deepEqual(PLACEMENT_AFTER_CLOSE, { surface: 'slack', inlineLayout: 'minimized' });
    assert.equal(showsSidebarCard(after), true);
    assert.equal(railTabState(after), 'shown');
  });
});

describe('railTabState', () => {
  it('is hidden outside a huddle', () => {
    assert.equal(railTabState(inSlack('page', 'idle')), 'hidden');
    assert.equal(railTabState(inSlack('page', 'failed')), 'hidden');
  });

  it('is selected only while the full call fills Slack', () => {
    assert.equal(railTabState(inSlack('page', 'joining')), 'selected');
    assert.equal(railTabState(inSlack('minimized')), 'shown');
    assert.equal(railTabState(popped), 'shown');
    assert.equal(railTabState(pip), 'shown');
  });
});

describe('showsSidebarCard', () => {
  it('shows while minimized or popped out and hides behind picture in picture', () => {
    assert.equal(showsSidebarCard(inSlack('minimized')), true);
    assert.equal(showsSidebarCard(popped), true);
    assert.equal(showsSidebarCard(pip), false);
  });

  it('hides beside the full call and outside a huddle', () => {
    assert.equal(showsSidebarCard(inSlack('page')), false);
    assert.equal(showsSidebarCard(inSlack('minimized', 'idle')), false);
    assert.equal(showsSidebarCard({ ...pip, status: 'failed' }), false);
  });

  it('keeps an error in the card only when the call was there', () => {
    assert.equal(showsSidebarCard(inSlack('minimized', 'failed')), true);
    assert.equal(showsSidebarCard(inSlack('page', 'failed')), false);
    assert.equal(showsSidebarCard({ ...popped, status: 'failed' }), false);
  });
});

describe('layoutAfterLeaving', () => {
  it('tucks the full call into the sidebar card', () => {
    assert.equal(layoutAfterLeaving(inSlack('page')), 'minimized');
  });

  it('leaves calls in their own window and idle layouts alone', () => {
    assert.equal(layoutAfterLeaving(popped), 'page');
    assert.equal(layoutAfterLeaving(pip), 'page');
    assert.equal(layoutAfterLeaving(inSlack('minimized')), 'minimized');
    assert.equal(layoutAfterLeaving(inSlack('page', 'idle')), 'page');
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

it('matches the chosen mute shortcut without consuming other modifier combinations', () => {
  const key = { key: ' ', code: 'Space', shiftKey: true, altKey: false, metaKey: true, ctrlKey: false };
  const shortcut = settings.muteShortcut.default;
  assert.equal(isMuteShortcut(key, shortcut, true), true);
  assert.equal(isMuteShortcut(key, shortcut, false), false);
  assert.equal(isMuteShortcut({ ...key, ctrlKey: true, metaKey: false }, shortcut, false), true);
  assert.equal(isMuteShortcut({ ...key, altKey: true }, shortcut, true), false);
  assert.equal(isMuteShortcut({ ...key, code: 'KeyM' }, shortcut, true), false);
  assert.equal(isMuteShortcut({ ...key, code: 'KeyM' }, 'CommandOrControl+Shift+M', true), true);
  assert.equal(isMuteShortcut({ ...key, code: 'KeyM', altKey: true, metaKey: false }, 'Alt+Shift+M', true), true);
});
it('ends a hold on the main key or either required modifier, in any release order', () => {
  const released = (key: string, code: string) => ({
    key,
    code,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ctrlKey: false,
  });
  const shortcut = settings.muteShortcut.default;
  assert.ok(releasesMuteShortcut(released(' ', 'Space'), shortcut, true));
  assert.ok(releasesMuteShortcut(released('Shift', 'ShiftRight'), shortcut, false));
  assert.ok(releasesMuteShortcut(released('Meta', 'MetaLeft'), shortcut, true));
  assert.ok(releasesMuteShortcut(released('Control', 'ControlLeft'), shortcut, false));
  assert.ok(releasesMuteShortcut(released('Alt', 'AltRight'), 'Alt+Shift+M', true));
  assert.ok(releasesMuteShortcut(released('µ', 'KeyM'), 'Alt+Shift+M', true));
  assert.equal(releasesMuteShortcut(released('m', 'KeyM'), shortcut, true), false);
  assert.equal(releasesMuteShortcut(released('Alt', 'AltLeft'), shortcut, true), false);
});

describe('isSidebarShortcut', () => {
  const key = (change: Partial<Parameters<typeof isSidebarShortcut>[0]> = {}) => ({
    key: '.',
    code: 'Period',
    ctrlKey: false,
    metaKey: true,
    altKey: false,
    shiftKey: false,
    ...change,
  });

  it('is Command-. on a Mac', () => {
    assert.equal(isSidebarShortcut(key(), true), true);
    assert.equal(isSidebarShortcut(key({ metaKey: false, ctrlKey: true }), true), false);
    assert.equal(isSidebarShortcut(key({ ctrlKey: true }), true), false);
    assert.equal(isSidebarShortcut(key({ shiftKey: true }), true), false);
    assert.equal(isSidebarShortcut(key({ altKey: true }), true), false);
    assert.equal(isSidebarShortcut(key({ key: ',', code: 'Comma' }), true), false);
  });

  it('is Control-. elsewhere', () => {
    assert.equal(isSidebarShortcut(key({ metaKey: false, ctrlKey: true }), false), true);
    assert.equal(isSidebarShortcut(key(), false), false);
  });
});

describe('isLeaveShortcut', () => {
  const key = (change: Partial<Parameters<typeof isLeaveShortcut>[0]> = {}) => ({
    key: 'H',
    code: 'KeyH',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: true,
    ...change,
  });

  it('is Command-Shift-H on a Mac', () => {
    assert.equal(isLeaveShortcut(key({ metaKey: true }), true), true);
    assert.equal(isLeaveShortcut(key({ metaKey: true, altKey: true }), true), false);
    assert.equal(isLeaveShortcut(key({ ctrlKey: true, altKey: true }), true), false);
  });

  it('is Control-Alt-Shift-H elsewhere', () => {
    assert.equal(isLeaveShortcut(key({ ctrlKey: true, altKey: true }), false), true);
    assert.equal(isLeaveShortcut(key({ ctrlKey: true }), false), false);
    assert.equal(isLeaveShortcut(key({ metaKey: true }), false), false);
  });
});

describe('nextSection', () => {
  it('wraps both ways and skips sections with nothing to focus', () => {
    const sections = [true, false, true, true];
    const walk = (from: number, backwards = false) => nextSection(sections, from, backwards);
    assert.deepEqual([walk(-1), walk(0), walk(2), walk(3)], [0, 2, 3, 0]);
    assert.deepEqual([walk(-1, true), walk(0, true), walk(2, true)], [3, 3, 0]);
    assert.equal(nextSection([false, false], 0, false), -1);
    assert.equal(nextSection([], -1, false), -1);
  });
});
