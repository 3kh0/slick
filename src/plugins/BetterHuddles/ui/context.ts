// What the call window needs from the plugin, handed down once instead of
// threading props through every tile.

import type { ToolbarButton } from '../meta.ts';
import type { SlackMember } from '$slick';
import type { CallState, HuddleCall } from '../huddleCall.ts';
import type { CallPreferences } from '../preferences.ts';
import type { InviteMember } from '../huddleInvite.ts';
import type { HuddleThread, ThreadTarget } from '../huddleThread.ts';
import type { SlackThreadProps } from '../slackThread.tsx';

export interface HuddleUiServices {
  useInlineLayout: () => 'page' | 'window' | 'minimized';
  setInlineLayout: (layout: 'page' | 'window' | 'minimized') => void;
  document: Document;
  detached: boolean;
  moveCall: (detached: boolean) => void;
  call: HuddleCall;
  /** Shows or hides the huddle thread: beside the call, or in Slack when it can't be embedded. */
  toggleThread: () => Promise<void>;
  closeThread: () => void;
  markThreadSeen: (replies: number) => void;
  /** True once after the pane is opened from the toolbar, so its composer takes focus. */
  takeThreadFocus: () => boolean;
  showThreadInSlack: (thread: ThreadTarget) => Promise<void>;
  useThread: () => HuddleThread | null;
  /** The thread's live reply count from Slack's store (a hook). */
  useReplyCount: (thread: ThreadTarget | null) => number | undefined;
  /** Slack's own thread pane, once Slick has found it. */
  getSlackThread: () => React.ComponentType<SlackThreadProps> | null;
  searchInviteMembers: (query: string, channelId: string) => Promise<InviteMember[]>;
  inviteDescription: (channelId: string) => string;
  copyHuddleLink: (roomId: string) => Promise<void>;
  inviteMember: (roomId: string, userId: string) => Promise<void>;
  loadTopic: (roomId: string) => Promise<string>;
  setTopic: (roomId: string, topic: string) => Promise<void>;
  /** Slick's `members.useMember` (a hook: same call order every render). */
  useMember: (userId: string) => SlackMember | undefined;
  /** "#general" / a DM partner's name for a conversation id. */
  conversationLabel: (channelId: string) => string;
  /** The "shrink people without video" setting, live (a hook). */
  useParticipantSide: () => 'left' | 'right';
  setParticipantSide: (side: 'left' | 'right') => void;
  useToolbar: () => { compactControls: boolean; autoHideControls: boolean; pinned: ToolbarButton[] };
  setToolbarOption: (key: 'compactControls' | 'autoHideControls' | ToolbarButton, value: boolean) => void;
  useCompactNoVideo: () => boolean;
  useHideNonVideo: () => boolean;
  setHideNonVideo: (hide: boolean) => void;
  useShowTalking: () => boolean;
  setShowTalking: (show: boolean) => void;
  /** Seconds a camera-off talker stays visible after going quiet, live (a hook). */
  useTalkHold: () => number;
  setTalkHold: (seconds: number) => void;
}

// Created on first use: plugin modules load before Slack has published its React global.
let context: React.Context<HuddleUiServices | null> | null = null;

export function huddleUiContext(): React.Context<HuddleUiServices | null> {
  context ??= React.createContext<HuddleUiServices | null>(null);
  return context;
}

export function useHuddleUi(): HuddleUiServices {
  const services = React.useContext(huddleUiContext());
  if (!services) throw new Error('[slick] [Better Huddles] call UI rendered outside its context provider');
  return services;
}

export function useCallState(): CallState {
  const { call } = useHuddleUi();
  return React.useSyncExternalStore(call.state.subscribe, call.state.get);
}

export function usePreferences(): CallPreferences {
  const { call } = useHuddleUi();
  return React.useSyncExternalStore(call.preferences.subscribe, call.preferences.get);
}
