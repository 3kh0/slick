import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HUDDLE_TAB_ID, isRailTabs, withHuddleTab, type RailTab } from '../../ui/railTabs.ts';

const slackTabs = (): RailTab[] => [
  { id: 'home', className: 'p-tab_rail__button p-tab_rail__button--active', onClick: () => {} },
  { id: 'dms', className: 'p-tab_rail__button', onClick: () => {} },
];
const huddle: RailTab = { id: HUDDLE_TAB_ID, className: 'p-tab_rail__button' };

describe('isRailTabs', () => {
  it("recognises Slack's rail, not Preferences", () => {
    assert.equal(isRailTabs(slackTabs()), true);
    assert.equal(isRailTabs([{ id: 'notifications' }, { id: 'advanced' }]), false);
    assert.equal(isRailTabs([{ id: 'home' }]), false);
    assert.equal(isRailTabs(undefined), false);
  });
});

describe('withHuddleTab', () => {
  it('leaves the rail alone outside a huddle', () => {
    const tabs = slackTabs();
    assert.equal(
      withHuddleTab(tabs, huddle, 'hidden', () => {}),
      tabs,
    );
  });

  it("puts the tab first without touching Slack's", () => {
    const tabs = slackTabs();
    const result = withHuddleTab(tabs, huddle, 'shown', () => {});
    assert.equal(result[0], huddle);
    assert.equal(result[1], tabs[0]);
    assert.equal(result.length, 3);
  });

  it("takes the selection and leaves the call before Slack's tab runs", () => {
    const calls: string[] = [];
    const tabs = slackTabs();
    tabs[1].onClick = (id) => calls.push(`slack:${id}`);
    const result = withHuddleTab(tabs, huddle, 'selected', () => calls.push('leave'));
    assert.equal(result[0].className, 'p-tab_rail__button p-tab_rail__button--active');
    assert.equal(result[1].className, 'p-tab_rail__button');
    result[2].onClick?.('dms', {} as React.UIEvent);
    assert.deepEqual(calls, ['leave', 'slack:dms']);
  });
});
