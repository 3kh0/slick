// Where the call shows inside Slack: the rail tab, the full call over Slack's
// content area, picture in picture, or the card at the bottom of the sidebar.

import type { CallStatus } from '../huddleCall.ts';

export type InlineLayout = 'page' | 'window' | 'minimized';

export interface CallPlacement {
  status: CallStatus;
  /** The call is in its own window. */
  detached: boolean;
  inlineLayout: InlineLayout;
}

export type RailTabState = 'hidden' | 'shown' | 'selected';

export const isActiveCall = (status: CallStatus) => status === 'joining' || status === 'connected';

export function railTabState({ status, detached, inlineLayout }: CallPlacement): RailTabState {
  if (!isActiveCall(status)) return 'hidden';
  return !detached && inlineLayout === 'page' ? 'selected' : 'shown';
}

/** The sidebar card shows while the call is hidden or popped out, never beside the full call or picture in picture. */
export function showsSidebarCard({ status, detached, inlineLayout }: CallPlacement): boolean {
  return isActiveCall(status) && (detached || inlineLayout === 'minimized');
}

/** Going to another rail tab (or conversation) tucks the full call away into the sidebar card. */
export function layoutAfterLeaving(placement: CallPlacement): InlineLayout {
  return railTabState(placement) === 'selected' ? 'minimized' : placement.inlineLayout;
}

interface ShortcutEvent {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Control-H (Control on every platform, Command or Shift or Option held is something else). */
export function isHuddleShortcut(event: ShortcutEvent): boolean {
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  return event.code === 'KeyH' || event.key.toLowerCase() === 'h';
}
