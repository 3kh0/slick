// What the call window needs from the plugin, handed down once instead of
// threading props through every tile.

import type { Burst, PickerProps, Theme } from './CallAppearance.tsx';
import type { HuddleSettings, ToolbarButton } from '../meta.ts';
import type { SlackMember } from '$slick';
import type { CallState, HuddleCall } from '../huddleCall.ts';
import type { CallPreferences } from '../preferences.ts';
import type { InviteMember, PendingInvitee } from '../huddleInvite.ts';
import type { HuddleThread, ThreadTarget } from '../huddleThread.ts';
import type { SlackScopeProps, SlackThreadProps } from '../slackThread.tsx';

export interface ProfileHover {
  Scope: React.ComponentType<SlackScopeProps>;
  Trigger: React.ComponentType<{ memberId: string; position?: string; children: React.ReactNode }>;
}
import type { CallSurface, InlineLayout } from './callNavigation.ts';
import type { NoiseSuppression } from '../media/voiceFocus.ts';
import type { BackgroundImage } from '../media/videoEffects.ts';
import type { Toasts } from '../toasts.ts';
import type { Transcript } from '../transcriptStore.ts';

export type SettingsPage =
  | 'General'
  | 'Audio'
  | 'Video'
  | 'Screen sharing'
  | 'Layout'
  | 'Toolbar'
  | 'Captions'
  | 'Shortcuts'
  | 'Diagnostics'
  | 'Effects';
export type SidebarPage = 'chat' | 'people' | 'captions' | 'notes';

export interface SavedTranscript {
  name: string;
  show: (() => Promise<unknown>) | null;
}

export interface HuddleUiServices {
  useSettings: () => HuddleSettings;
  setSetting: <K extends keyof HuddleSettings>(key: K, value: HuddleSettings[K]) => Promise<void>;
  useShortcutStatus: () => { label?: string; error?: 'wayland' | 'conflict' };
  useSlackPref: (pref: string) => boolean;
  setSlackPref: (pref: string, value: boolean) => Promise<void>;
  openSettings: (section?: SettingsPage) => void;
  desktop: boolean;
  linuxAudioApps: () => Promise<{ label: string; value: string }[]>;
  useShareAudio: () => boolean;
  toggleScreenShare: () => Promise<void>;
  /** Stops sharing and asks what to share again. */
  restartScreenShare: () => Promise<void>;
  effectDrafts: Map<string, { name: string; source: string }>;
  useInlineLayout: () => InlineLayout;
  document: Document;
  /** Where this UI renders. */
  surface: CallSurface;
  automaticPip: boolean;
  /** Where the call is right now (a hook; the sidebar card uses it while the call is in another window). */
  useCallSurface: () => CallSurface;
  /** Shows the full call: inside Slack's content area, or by bringing its own window forward. */
  openCall: () => void;
  openFullCall: () => void;
  openThreadInSlack: () => Promise<void>;
  /** Moves the call to another surface and opens the next huddle there too. */
  moveCall: (surface: CallSurface) => void;
  /** Picture in picture: restores the window or gives a menu room temporarily. */
  fitPip: (view: Window, panel: 'menu' | 'dialog' | null) => void;
  movePip: (view: Window, left: number, top: number) => Promise<void>;
  /** The layout picture in picture will open in, going by any size you gave it (a hook). */
  usePipLayout: () => HuddleSettings['pipLayout'];
  /** Switches to a layout at its own size, even when it's already the chosen one. */
  choosePipLayout: (layout: HuddleSettings['pipLayout']) => Promise<void>;
  /** Picture in picture: remembers the current size and position. */
  rememberPip: (view: Window) => void;
  openChannel: () => Promise<void>;
  useTopic: () => string;
  setPins: (keys: ToolbarButton[], card: boolean) => Promise<void>;
  call: HuddleCall;
  /** Which sidebar page is open beside the stage (a hook). */
  useSidebar: () => SidebarPage | null;
  /** Opens a sidebar page, or closes the sidebar. Chat opens in Slack when the thread can't be embedded. */
  showSidebar: (page: SidebarPage | null) => Promise<void>;
  markThreadSeen: (replies: number) => void;
  /** True once after the pane is opened from the toolbar, so its composer takes focus. */
  takeThreadFocus: () => boolean;
  showThreadInSlack: (thread: ThreadTarget) => Promise<void>;
  useThread: () => HuddleThread | null;
  /** The thread's live reply count from Slack's store (a hook). */
  useReplyCount: (thread: ThreadTarget | null) => number | undefined;
  /** Slack's own thread pane, once Slick has found it. */
  getPicker: () => React.ComponentType<PickerProps> | null;
  useBursts: () => Burst[];
  getReactionScope: () => React.ComponentType<SlackScopeProps> | null;
  renderEmoji: (value: string, size: 'xlarge' | 'medium') => React.ReactNode;
  useThemes: () => Theme[] | undefined;
  useThemeId: (roomId: string) => string;
  loadThemes: (roomId: string) => Promise<void>;
  chooseTheme: (roomId: string, id: string) => Promise<void>;
  useInviteDeclines: (room: string) => void;
  toasts: Toasts;
  canMute: (id: string) => boolean;
  useNotesId: (channelId: string) => string | undefined;
  createNotes: () => Promise<void>;
  openNotes: (fileId: string) => Promise<void>;
  getCanvas: () => React.ComponentType<{ fileId: string; view: Window }> | null;
  getSlackThread: () => React.ComponentType<SlackThreadProps> | null;
  /** Slack's profile hover card for a name or photo, and the scope it needs; null until Slick has found them. */
  getProfileHover: () => ProfileHover | null;
  searchInviteMembers: (query: string, channelId: string) => Promise<InviteMember[]>;
  inviteDescription: (channelId: string) => string;
  copyHuddleLink: (roomId: string) => Promise<void>;
  inviteMember: (roomId: string, userId: string) => Promise<void>;
  /** Everyone else in this huddle as far as Slack knows, which it does before the call connects (a hook). */
  usePeopleInHuddle: () => string[];
  /** People invited to the huddle you're in who haven't joined yet, from Slack (a hook). */
  useInvitees: () => PendingInvitee[];
  setTopic: (roomId: string, topic: string) => Promise<void>;
  /** The transcript of the huddle you're in (a hook). */
  useTranscript: () => Transcript | null;
  /** Why Slack wouldn't transcribe for the Captions page; '' otherwise (a hook). */
  useTranscriptionError: () => string;
  /** Saves the whole transcript as a .txt file in Downloads; `show` reveals it, where Slick can. */
  downloadTranscript: () => Promise<SavedTranscript | undefined>;
  /** Opens someone's profile in Slack, the way clicking a message's sender does. */
  showProfile: (userId: string) => void;
  /** Slick's `members.useMember` (a hook: same call order every render). */
  useMember: (userId: string) => SlackMember | undefined;
  /** "#general" / a DM partner's name for a conversation id. */
  conversationLabel: (channelId: string) => string;
  /** The noise suppression setting, live (a hook). */
  useNoiseSuppression: () => NoiseSuppression;
  setNoiseSuppression: (mode: NoiseSuppression) => void;
  /** Your background images (a hook). */
  useBackgroundImages: () => readonly BackgroundImage[];
  /** Downscales and keeps an image; rejects with a message for you. Resolves to its id. */
  addBackgroundImage: (file: Blob) => Promise<string>;
  removeBackgroundImage: (id: string) => Promise<void>;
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

/** Your own camera shows mirrored, unless an effect draws it. */
export function useMirrorOwnVideo(): boolean {
  const { call } = useHuddleUi();
  usePreferences();
  return useHuddleUi().useSettings().mirrorPreview && call.videoPlan().effect === null;
}
