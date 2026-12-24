// The pre-join popover: where it goes, which placements it offers, and how focus moves inside it.

import type { LayoutSetting } from './ui/callNavigation.ts';

export const PLACEMENT_CHOICES: readonly { layout: LayoutSetting; label: string }[] = [
  { layout: 'page', label: 'In Slack' },
  { layout: 'minimized', label: 'Minimized' },
  { layout: 'separate', label: 'In a new window' },
  { layout: 'pip', label: 'Picture in picture' },
];

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type PopoverPosition = { kind: 'anchored'; left: number; top: number; arrowLeft: number } | { kind: 'centered' };

const EDGE = 8;
const GAP = 10;
const ARROW_INSET = 18;

/**
 * Under the anchor, its right edge lined up with the anchor's and kept inside
 * the window; centered when there's no anchor on screen or no room below it.
 * The arrow points at `pointAt` (the headphones of Slack's button group), else the anchor.
 */
export function popoverPosition(
  anchor: Rect | null,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  pointAt: Rect | null = null,
): PopoverPosition {
  if (!anchor || anchor.width <= 0 || anchor.height <= 0) return { kind: 'centered' };
  const anchorRight = anchor.left + anchor.width;
  const offscreen = anchorRight <= 0 || anchor.left >= viewport.width || anchor.top + anchor.height <= 0;
  if (offscreen || anchor.top >= viewport.height) return { kind: 'centered' };
  if (size.width + EDGE * 2 > viewport.width) return { kind: 'centered' };
  const top = anchor.top + anchor.height + GAP;
  if (top + size.height + EDGE > viewport.height) return { kind: 'centered' };
  const left = Math.min(Math.max(EDGE, anchorRight - size.width), viewport.width - EDGE - size.width);
  const target = pointAt && pointAt.width > 0 ? pointAt : anchor;
  const center = target.left + target.width / 2 - left;
  const arrowLeft = Math.min(Math.max(ARROW_INSET, center), size.width - ARROW_INSET);
  return { kind: 'anchored', left, top, arrowLeft };
}

/**
 * The element to anchor to: the Huddle button that was just clicked, or for
 * the keyboard shortcut the header button of the conversation on screen.
 */
export function pickAnchor<T>({
  clicked,
  headerButton,
  viewChannelId,
  channelId,
}: {
  clicked: T | null;
  headerButton: T | null;
  viewChannelId: string | undefined;
  channelId: string;
}): T | null {
  if (clicked) return clicked;
  return viewChannelId === channelId ? headerButton : null;
}

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** Tab and the arrow keys go round the popover's controls; null leaves the key alone. */
export function nextFocusIndex(current: number, count: number, key: string, shiftKey = false): number | null {
  const step = key === 'Tab' ? (shiftKey ? -1 : 1) : STEPS[key];
  if (!step || count === 0) return null;
  if (current < 0) return step > 0 ? 0 : count - 1;
  return (current + step + count) % count;
}

/** Who's in the huddle you'd join, by name. */
export function whoIsHere(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} is here`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are here`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? 'other' : 'others'} are here`;
}

/** Ids of the people in a conversation's huddle right now, from Slack's own state, as one comma-joined key. */
export function huddleParticipantKey(state: any, channelId: string, selfId?: string): string {
  const callId = state?.huddles?.activeChannels?.[channelId]?.callId;
  const call = callId ? state?.allCalls?.byId?.[callId] : undefined;
  if (!call || call.hasEnded) return '';
  const ids: string[] = [];
  for (const participant of call.activeParticipants ?? []) {
    const id = participant?.slackId;
    if (typeof id === 'string' && id && id !== selfId && !ids.includes(id)) ids.push(id);
  }
  return ids.join(',');
}

/** The conversation on screen, from Slack's route. */
export function routeChannelId(pathname: string): string | undefined {
  return /^\/client\/[TE][A-Z0-9]+\/([CDG][A-Z0-9]+)/.exec(pathname)?.[1];
}
