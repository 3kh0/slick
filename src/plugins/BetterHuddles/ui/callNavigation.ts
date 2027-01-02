// Where the call shows: in Slack (the full call with the rail tab selected, or
// tucked into the sidebar card), popped out into its own window, or picture in
// picture in a small floating window.

import type { CallStatus } from '../huddleCall.ts';

/** Which window renders the call. */
export type CallSurface = 'slack' | 'popout' | 'pip';
/** How the call shows while it's in Slack's own window. */
export type InlineLayout = 'page' | 'minimized';
/** The "Open huddles as" setting. */
export type LayoutSetting = 'page' | 'minimized' | 'separate' | 'pip';

export interface CallPlacement {
  status: CallStatus;
  surface: CallSurface;
  inlineLayout: InlineLayout;
}

export type RailTabState = 'hidden' | 'shown' | 'selected';

export const isActiveCall = (status: CallStatus) => status === 'joining' || status === 'connected';

/** Where a huddle that's starting goes. */
export function placementForLayout(layout: LayoutSetting): Omit<CallPlacement, 'status'> {
  if (layout === 'separate') return { surface: 'popout', inlineLayout: 'page' };
  if (layout === 'pip') return { surface: 'pip', inlineLayout: 'page' };
  return { surface: 'slack', inlineLayout: layout === 'minimized' ? 'minimized' : 'page' };
}

/** The setting that opens the next huddle where this one is now. */
export function layoutForPlacement({ surface, inlineLayout }: Omit<CallPlacement, 'status'>): LayoutSetting {
  if (surface === 'popout') return 'separate';
  if (surface === 'pip') return 'pip';
  return inlineLayout;
}

/** Closing the call's own window keeps the call, tucked into the sidebar card. */
export const PLACEMENT_AFTER_CLOSE: Omit<CallPlacement, 'status'> = { surface: 'slack', inlineLayout: 'minimized' };

export function railTabState({ status, surface, inlineLayout }: CallPlacement): RailTabState {
  if (!isActiveCall(status)) return 'hidden';
  return surface === 'slack' && inlineLayout === 'page' ? 'selected' : 'shown';
}

export function showsSidebarCard(placement: CallPlacement): boolean {
  if (placement.status === 'failed') return placement.surface === 'slack' && placement.inlineLayout === 'minimized';
  return placement.surface !== 'pip' && isActiveCall(placement.status) && railTabState(placement) !== 'selected';
}

/** Going to another rail tab (or conversation) tucks the full call away into the sidebar card. */
export function layoutAfterLeaving(placement: CallPlacement): InlineLayout {
  return railTabState(placement) === 'selected' ? 'minimized' : placement.inlineLayout;
}

export function isMuteShortcut(e: ShortcutEvent, key: string, mac: boolean) {
  const alt = key === 'Alt+Shift+M';
  return (
    e.shiftKey &&
    e.altKey === alt &&
    e.ctrlKey === (!alt && !mac) &&
    e.metaKey === (!alt && mac) &&
    e.code === (key.endsWith('Space') ? 'Space' : 'KeyM')
  );
}

export function releasesMuteShortcut(e: ShortcutEvent, key: string, mac: boolean) {
  const modifier = key === 'Alt+Shift+M' ? 'Alt' : mac ? 'Meta' : 'Control';
  return e.code === (key.endsWith('Space') ? 'Space' : 'KeyM') || e.key === 'Shift' || e.key === modifier;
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

/** Slack's join/leave shortcut: Command-Shift-H on a Mac, Control-Alt-Shift-H elsewhere. */
export function isLeaveShortcut(event: ShortcutEvent, mac: boolean): boolean {
  if (
    !event.shiftKey ||
    (mac ? !event.metaKey || event.ctrlKey || event.altKey : !event.ctrlKey || !event.altKey || event.metaKey)
  )
    return false;
  return event.code === 'KeyH' || event.key.toLowerCase() === 'h';
}

/** Command-. on a Mac, Control-. elsewhere. */
export function isSidebarShortcut(event: ShortcutEvent, mac: boolean): boolean {
  if (event.altKey || event.shiftKey || event.ctrlKey === mac || event.metaKey !== mac) return false;
  return event.key === '.' || event.code === 'Period';
}

/** The next section F6 can focus after `from` (-1 for none), wrapping around; -1 if there isn't one. */
export function nextSection(focusable: boolean[], from: number, backwards: boolean): number {
  const count = focusable.length;
  const start = from === -1 && backwards ? 0 : from;
  for (let step = 1; step <= count; step++) {
    const index = (start + (backwards ? -step : step) + count) % count;
    if (focusable[index]) return index;
  }
  return -1;
}
