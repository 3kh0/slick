// The Huddle tab in Slack's left rail: where it goes and how it takes over the selection.

import type { RailTabState } from './callNavigation.ts';

export const HUDDLE_TAB_ID = 'slick-huddle';
const ACTIVE_CLASS = 'p-tab_rail__button--active';
// Slack's own rail tabs (the Preferences dialog's Tabs never has these).
const RAIL_TAB_IDS = new Set(['activity', 'activity-inbox', 'dms', 'later', 'unified-files', 'platform', 'today']);

export interface RailTab {
  id?: string;
  className?: string;
  title?: React.ReactNode;
  onClick?: (id: string, event: React.UIEvent) => void;
}

export const isRailTabs = (tabs: RailTab[] | undefined) =>
  Array.isArray(tabs) &&
  tabs.some((tab) => tab.id === 'home') &&
  tabs.some((tab) => tab.id !== undefined && RAIL_TAB_IDS.has(tab.id));

/** Slack draws a tab's filled icon from an `isActive` prop inside its title, separately from the active class. */
function deactivateTitle(title: React.ReactNode): React.ReactNode {
  if (!React.isValidElement<{ isActive?: boolean; children?: React.ReactNode }>(title)) return title;
  if (title.props.isActive) return React.cloneElement(title, { isActive: false });
  if (title.props.children === undefined) return title;
  return React.cloneElement(title, { children: React.Children.map(title.props.children, deactivateTitle) });
}

/**
 * The rail with the Huddle tab first. While the call is on screen it's the
 * selected tab, and picking any of Slack's tabs calls `onLeave` first. The tab
 * isn't draggable (no `buttonWrapper`), and Slack's reordering works from its
 * own indices, so it never ends up in `tab_rail_customization_order`.
 */
export function withHuddleTab<T extends RailTab>(
  tabs: T[],
  huddleTab: T | null,
  state: RailTabState,
  onLeave: () => void,
): T[] {
  if (state === 'hidden') return tabs;
  if (state === 'shown') return huddleTab ? [huddleTab, ...tabs] : tabs;
  // Clicking the current Slack tab must still minimise the inline call.
  const slackTabs = tabs.map((tab) => {
    const onClick = (id: string, event: React.UIEvent) => {
      onLeave();
      tab.onClick?.(id, event);
    };
    if (!huddleTab) return { ...tab, onClick };
    return {
      ...tab,
      onClick,
      className: tab.className
        ?.split(' ')
        .filter((name) => name !== ACTIVE_CLASS)
        .join(' '),
      ...(tab.title === undefined ? {} : { title: deactivateTitle(tab.title) }),
    };
  });
  if (!huddleTab) return slackTabs;
  return [{ ...huddleTab, className: `${huddleTab.className ?? ''} ${ACTIVE_CLASS}`.trim() }, ...slackTabs];
}
