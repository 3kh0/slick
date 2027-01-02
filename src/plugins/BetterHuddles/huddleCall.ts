// The huddle you're in.
// Joining is rooms.join (which also starts a huddle if none is running), then
// connecting straight to AWS Chime with the credentials it returns, so Slack's
// own huddle client is never involved. Audio starts with the call; camera and
// screen share are opt-in toggles.

import { createAnnotations } from './annotations.ts';
import { roomHasEnded } from './huddleResume.ts';
import { endedRoom, restartBudget } from './huddleRestart.ts';
import type { Sticker } from './media/stickers.ts';
import type { Reaction } from './media/peer.ts';
import type {
  CallAttendee,
  DroppedAttendee,
  ChimeCredentials,
  ConnectionHealth,
  MediaSession,
  MediaSessionFactory,
  PingSample,
  VideoTile,
} from './media/mediaSession.ts';
import type { CallPreferences } from './preferences.ts';
import {
  addEffect,
  deleteEffect,
  updateEffect,
  videoPlan,
  type BackgroundImage,
  type VideoPlan,
} from './media/videoEffects.ts';
import { NO_AUDIO_PROCESSING, type AudioProcessing, type NoiseSuppression } from './media/voiceFocus.ts';
import {
  applyTranscriptResult,
  type HeldCaptionWord,
  type TranscriptionStatus,
  type TranscriptResult,
} from './captions.ts';
import { createCallLog, describeError, type CallLog } from './callLog.ts';
import type { Microphone, openMicrophoneEarly } from './media/earlyMicrophone.ts';
import { callWithFallback, postSlackMethod, SlackApiError, type TeamCredential } from './slackApi.ts';
import { createValueStore } from './valueStore.ts';

function withSpeakers(current: CallState, speakingAttendees: Set<string>): CallState {
  const { attendees, participants, localUserId, lastSpeaker } = current;
  const speaking = new Set(attendees.filter((a) => speakingAttendees.has(a.attendeeId)).map((a) => a.userId));
  // Keep call order, with your own device last when people talk over one another.
  if (speaking.delete(localUserId)) speaking.add(localUserId);
  const keep = lastSpeaker && (speaking.size ? speaking.has(lastSpeaker) : participants.includes(lastSpeaker));
  return {
    ...current,
    speakingAttendees,
    speaking,
    lastSpeaker: keep ? lastSpeaker : (speaking.values().next().value ?? null),
  };
}

export type CallStatus = 'idle' | 'joining' | 'connected' | 'failed';

export interface CallState {
  status: CallStatus;
  rejoining: boolean;
  channelId: string;
  roomId: string;
  muted: boolean;
  micHint: string;
  activeAudioInputId?: string;
  /** Slack user ids currently talking, on any of their devices. */
  speaking: Set<string>;
  lastSpeaker: string | null;
  /** Attendee ids currently talking. */
  speakingAttendees: Set<string>;
  /** The attendee who has the floor, from Chime's smoothed active-speaker detection; null when it's quiet. */
  activeSpeaker: string | null;
  /** Attendee ids with their microphone muted (from Chime; may lag a moment). */
  mutedAttendees: Set<string>;
  stickers: Map<string, Sticker>;
  raisedHands: Set<string>;
  pinnedAttendees: ReadonlySet<string>;
  /** Slack user ids connected to the call (from Chime presence), each once. */
  participants: string[];
  /** Each connection to the call (someone on two devices is two), in join order. */
  attendees: CallAttendee[];
  /** People whose connection dropped, who may still come back. */
  dropped: DroppedAttendee[];
  /** Your Slack user id in the team the call was joined with. */
  localUserId: string;
  /** This device's attendee id, once rooms.join hands one out. */
  localAttendeeId: string;
  /** Date.now() when audio connected. */
  connectedAt: number;
  /** Your video is on (the camera, or an effect that draws its own picture). */
  audioOnly: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  /** Cameras and screen shares to show (yours included), screen shares first. */
  tiles: VideoTile[];
  /** You turned the captions over the call on. */
  captionsOn: boolean;
  /** When you last turned them on (Date.now()); they show only what was said since. */
  captionsSince: number;
  /** The latest transcribed words, oldest first, whoever asked for transcription. */
  captions: HeldCaptionWord[];
  /** You asked Slack to transcribe (for the captions or the Captions page); Slack keeps going until everyone who asked stops. */
  transcriptionRequested: boolean;
  /** Chime says the huddle is being transcribed, for whoever asked. */
  transcribing: boolean;
  /** The language captions are generated in, like `en-US`; '' until Chime says. */
  captionLanguage: string;
  /** Why transcription last failed, from Chime; '' otherwise. */
  transcriptionFailure: string;
  /** Chime lost the connection and is getting it back. */
  reconnecting: boolean;
  /** Connected, but no audio from you is going out. */
  audioStalled: boolean;
  /** How well your connection is doing, apart from reconnects. */
  connectionHealth: ConnectionHealth;
  /** The Chime media region the huddle runs in, like `us-east-2`; '' until connected. */
  mediaRegion: string;
  /** Why joining failed, or why the call ended on its own; shown in the call window. */
  message: string;
  /** The failed call can be joined again: false once its huddle is over. */
  canRetry: boolean;
  /** Nothing broke: you joined on another device or were removed. */
  removed: boolean;
  /** The noise suppression your microphone is running through. */
  audioProcessing: AudioProcessing;
  /** Joined alongside your other devices instead of moving the huddle off them. */
  multiDevice: boolean;
}

interface RoomsJoinResponse {
  call?: { call_id?: string; free_willy?: { meeting?: Record<string, unknown>; attendee?: Record<string, unknown> } };
  huddle?: { id?: string; thread_root_ts?: string };
}

export const IDLE_CALL: CallState = {
  status: 'idle',
  rejoining: false,
  channelId: '',
  roomId: '',
  muted: false,
  micHint: '',
  speaking: new Set(),
  lastSpeaker: null,
  speakingAttendees: new Set(),
  activeSpeaker: null,
  mutedAttendees: new Set(),
  stickers: new Map(),
  raisedHands: new Set(),
  pinnedAttendees: new Set(),
  participants: [],
  attendees: [],
  dropped: [],
  localAttendeeId: '',
  localUserId: '',
  connectedAt: 0,
  audioOnly: false,
  cameraOn: false,
  screenSharing: false,
  tiles: [],
  captionsOn: false,
  captionsSince: 0,
  captions: [],
  transcriptionRequested: false,
  transcribing: false,
  captionLanguage: '',
  transcriptionFailure: '',
  reconnecting: false,
  audioStalled: false,
  connectionHealth: 'good',
  mediaRegion: '',
  message: '',
  canRetry: false,
  removed: false,
  audioProcessing: NO_AUDIO_PROCESSING,
  multiDevice: false,
};

/**
 * Chime region to ask for when starting a huddle. Only regions seen working in
 * third-party clients are used; joining an existing huddle uses that huddle's
 * region regardless.
 */
export function preferredHuddleRegion(timeZone: string): string {
  if (/^(Australia|Pacific|Asia|Indian)\//.test(timeZone)) return 'ap-southeast-2';
  if (/^America\/(Los_Angeles|Vancouver|Tijuana|Phoenix|Denver|Boise|Edmonton|Anchorage)$/.test(timeZone)) {
    return 'us-west-1';
  }
  return 'us-east-2';
}

/** The call after Chime announces a change in the huddle's transcription. */
export function withStatus(state: CallState, { state: change, languageCode, message }: TranscriptionStatus): CallState {
  const transcribing = change === 'started' || change === 'resumed';
  return {
    ...state,
    transcribing,
    // Chime won't finish what it was hearing.
    captions: transcribing ? state.captions : state.captions.filter((word) => !word.partial),
    captionLanguage: languageCode ?? state.captionLanguage,
    transcriptionFailure: change === 'failed' ? message || 'Transcription failed.' : '',
  };
}

export function credentialsFrom(response: RoomsJoinResponse): ChimeCredentials {
  const meeting = response.call?.free_willy?.meeting;
  const attendee = response.call?.free_willy?.attendee;
  if (!meeting || !attendee) {
    throw new Error('Slack didn’t send the audio credentials for this huddle.');
  }
  return { meeting, attendee };
}

export interface HuddleCallDeps {
  /** Tokens that may act for the current window, best first. */
  teams: () => TeamCredential[];
  createMedia: MediaSessionFactory;
  /** Opens the microphone as soon as you join, without waiting for Slack's answer. */
  prepareMedia?: typeof openMicrophoneEarly;
  timeZone?: () => string;
  join?: typeof callWithFallback;
  post?: typeof postSlackMethod;
  /** Where join steps and Chime's messages go; shown (and copyable) in the call window. */
  log?: CallLog;
  /** Devices, effects and backgrounds to start from; they outlive any one call. */
  preferences: CallPreferences;
  /** Your background images (backgroundImages.ts). */
  backgroundImages?: () => readonly BackgroundImage[];
  /** Called after every preferences change, to remember it. */
  savePreferences?: (preferences: CallPreferences) => void;
  autoRejoin?: () => boolean;
  /** You turned captions on or off; not called when Slack refuses. */
  onCaptionsChosen?: (on: boolean) => void;
  onMeetingEnded?: () => void;
  capture?: import('./media/shareAudio.ts').Capture;
  allowMute?: (userId: string) => boolean;
  onMutedBy?: (userId: string) => void;
  onCameraFailed?: (error: unknown) => void;
  onKeyboardMute?: (muted: boolean) => void;
  onReaction?: (userId: string, reaction: Reaction) => void;
  onTranscript?: (roomId: string, result: TranscriptResult) => void;
}

/** What rooms.leave needs to take you out of a room you joined. */
interface JoinedRoom {
  /** The token rooms.join worked with; rooms.leave must use the same one. */
  team: TeamCredential;
  channelId: string;
  /** rooms.join's `call.call_id` (R…). */
  callId: string;
  /** Your Chime attendee id from rooms.join's credentials. */
  attendeeId: string;
}

interface JoinOptions {
  muted?: boolean;
  cameraOn?: boolean;
  multiDevice?: boolean;
  /** Only join if this huddle is still going, rather than starting a new one. */
  roomId?: string;
  /** Rejoining the call you're in: settles once its old connection is closed. */
  stopped?: Promise<unknown>;
}

/** Why you're asking Slack to transcribe: the captions over the call, or the Captions page. */
export type TranscriptionReason = 'overlay' | 'page';

/** Slack's own client sends `user_initiated`, or `unload` from its page-unload beacon. */
type LeaveReason = 'user_initiated' | 'unload';

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';

// About 40 seconds of ping, one reading a second.
const MAX_PING_SAMPLES = 40;
const MUTE_HOLD_MS = 300;

export function createHuddleCall({
  teams,
  createMedia,
  prepareMedia,
  timeZone = browserTimeZone,
  join: joinWithFallback = callWithFallback,
  post = postSlackMethod,
  log = createCallLog(),
  preferences: initialPreferences,
  backgroundImages = () => [],
  savePreferences = () => {},
  autoRejoin = () => false,
  onCaptionsChosen = () => {},
  onMeetingEnded = () => {},
  capture,
  allowMute = () => false,
  onMutedBy,
  onCameraFailed,
  onKeyboardMute,
  onReaction,
  onTranscript = () => {},
}: HuddleCallDeps) {
  const state = createValueStore<CallState>(IDLE_CALL);
  const preferences = createValueStore<CallPreferences>(initialPreferences);
  // Out of `state`: a new reading every second would re-render everything that reads the call.
  const pings = createValueStore<PingSample[]>([]);
  let media: MediaSession | null = null;
  let mutePress: { started: number; unmuted: boolean } | null = null;
  const annotations = createAnnotations(state, (message) => media?.sendPeer?.(message));
  let joinedRoom: JoinedRoom | null = null;
  // The room whose transcription you asked Slack for and haven't released yet.
  let transcribedRoom: JoinedRoom | null = null;
  // What you want transcription for; one request covers them all.
  const transcriptionReasons = new Set<TranscriptionReason>();
  let transcriptionSync: Promise<void> = Promise.resolve();
  // Ignore late callbacks from a cancelled join or a previous room.
  let attempt = 0;
  let joinAbort: AbortController | null = null;
  let closed = false;
  let retryJoin: (() => Promise<void>) | null = null;
  const canRestart = restartBudget();
  let pendingEnd: {
    room: JoinedRoom;
    resume: Pick<CallState, 'muted' | 'cameraOn' | 'multiDevice'>;
    stopped: Promise<void>;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  let autoGain = true;
  let videoStats = false;
  let videoEpoch = 0;
  let availableTiles: VideoTile[] = [];
  let noiseSuppression: NoiseSuppression = 'voiceFocus';
  const displayHeights = new Map<string, number>();

  function nextAttempt() {
    joinAbort?.abort();
    joinAbort = null;
    return ++attempt;
  }

  /**
   * rooms.leave with the arguments Slack's own client sends (its `leaveRoom`
   * fetcher). Dropping the Chime connection already takes you out of the audio.
   * Some workspaces always refuse with feature_not_enabled, which Slack's client
   * expects too.
   */
  async function tellSlackWeLeft(room: JoinedRoom, reason: LeaveReason, keepalive = false) {
    const params = { channel_id: room.channelId, call_id: room.callId, attendee_id: room.attendeeId, reason };
    try {
      await post(room.team, 'rooms.leave', params, { keepalive });
      log.add('info', `rooms.leave sent for ${room.callId} (${reason})`);
    } catch (error) {
      const message = `rooms.leave failed (audio is already disconnected): ${(error as Error).message}`;
      const expected = error instanceof SlackApiError && error.code === 'feature_not_enabled';
      log.add(expected ? 'info' : 'warn', message);
      if (!expected) console.warn(`[slick] [Better Huddles] ${message}`);
    }
  }

  /** rooms.stopTranscription: Slack counts who wants captions, and a request it never hears back about stays counted. */
  async function releaseTranscription(keepalive = false): Promise<void> {
    const room = transcribedRoom;
    if (!room) return;
    transcribedRoom = null;
    if (joinedRoom === room) state.update((latest) => ({ ...latest, transcriptionRequested: false }));
    try {
      await post(room.team, 'rooms.stopTranscription', { call_id: room.callId }, { keepalive });
      log.add('info', `rooms.stopTranscription sent for ${room.callId}`);
    } catch (error) {
      log.add('warn', `rooms.stopTranscription failed: ${describeError(error)}`);
    }
  }

  async function connectMedia(
    credentials: ChimeCredentials,
    localUserId: string,
    thisAttempt: number,
    muted: boolean,
    roomId: string,
    signal: AbortSignal,
    microphone?: Microphone,
  ) {
    const isCurrent = () => thisAttempt === attempt;
    const patch = (change: Partial<CallState>) => isCurrent() && state.update((current) => ({ ...current, ...change }));
    return createMedia({
      capture,
      microphone,
      audioInputId: preferences.get().audioInputId,
      audioOutputId: preferences.get().audioOutputId,
      noiseSuppression,
      autoGain,
      videoPlan: currentPlan(),
      credentials,
      roomId,
      localUserId,
      startMuted: muted,
      signal,
      log: log.add,
      callbacks: {
        onMicUnavailable: (hint) => patch({ micHint: hint, muted: true, activeAudioInputId: undefined }),
        onMicSelected: (activeAudioInputId) => patch({ micHint: '', activeAudioInputId }),
        onPeerEvent: ({ attendeeId, userId, message }) => {
          const current = state.get();
          if (
            !isCurrent() ||
            current.status !== 'connected' ||
            attendeeId === current.localAttendeeId ||
            !current.attendees.some((a) => a.attendeeId === attendeeId && a.userId === userId)
          )
            return;
          if ('value' in message) return onReaction?.(userId, message);
          if (message.kind !== 'mute') return annotations.receive(attendeeId, message);
          if (!media || message.target !== current.localAttendeeId || current.muted || !allowMute(userId)) return;
          media.setMuted(true);
          state.update((s) => ({ ...s, muted: true }));
          onMutedBy?.(userId);
        },
        onSpeaking: (speakingAttendees) =>
          isCurrent() && state.update((current) => withSpeakers(current, speakingAttendees)),
        onActiveSpeaker: (activeSpeaker) => patch({ activeSpeaker }),
        onMutedChanged: (mutedAttendees) => patch({ mutedAttendees }),
        onStickersChanged: (stickers) => {
          const raisedHands = new Set<string>();
          for (const [id, sticker] of stickers) if (sticker === 'raised_hand') raisedHands.add(id);
          patch({ stickers, raisedHands });
        },
        onTilesChanged: (tiles) => {
          if (thisAttempt !== attempt) return;
          availableTiles = tiles;
          if (!state.get().audioOnly) patch({ tiles });
        },
        onParticipantsChanged: (attendees, dropped = []) =>
          isCurrent() &&
          state.update((current) => {
            const participants = [...new Set(attendees.map((attendee) => attendee.userId))];
            const present = new Set([...attendees, ...dropped].map(({ attendeeId }) => attendeeId));
            present.add(current.localAttendeeId);
            const known = new Set(current.attendees.map(({ attendeeId }) => attendeeId));
            const pinnedAttendees = new Set<string>();
            for (const id of current.pinnedAttendees) {
              if (present.has(id)) pinnedAttendees.add(id);
              else {
                // Back from a dropped connection under a new id.
                const person = current.dropped.find(({ attendeeId }) => attendeeId === id);
                const back = attendees.find((a) => a.userId === person?.userId && !known.has(a.attendeeId));
                if (back) pinnedAttendees.add(back.attendeeId);
              }
            }
            return withSpeakers(
              { ...current, attendees, dropped, participants, pinnedAttendees },
              current.speakingAttendees,
            );
          }),
        onScreenShareEnded: () => patch({ screenSharing: false }),
        onAudioProcessing: (audioProcessing) => patch({ audioProcessing }),
        onTranscript: (result) => {
          if (!isCurrent()) return;
          state.update((current) => ({
            ...current,
            captions: applyTranscriptResult(current.captions, result, Date.now()),
            transcribing: true,
            captionLanguage: result.languageCode ?? current.captionLanguage,
          }));
          onTranscript(roomId, result);
        },
        onTranscriptionStatus: (status) => isCurrent() && state.update((current) => withStatus(current, status)),
        onReconnecting: (reconnecting) => patch({ reconnecting }),
        onAudioStalled: (audioStalled) => patch({ audioStalled }),
        onConnectionHealth: (connectionHealth) => patch({ connectionHealth }),
        onPing: (ms) =>
          isCurrent() && pings.update((samples) => [...samples.slice(1 - MAX_PING_SAMPLES), { at: Date.now(), ms }]),
        onEnded: (reason, meetingEnded, removed) => {
          if (!isCurrent()) return;
          if (meetingEnded && joinedRoom) {
            handleEnd(joinedRoom);
            return;
          }
          log.add('warn', `call ended by Chime: ${reason}`);
          const { channelId, multiDevice, muted: wasMuted } = state.get();
          const resume = { muted: wasMuted || !!mutePress?.unmuted, multiDevice, roomId };
          mutePress = null;
          nextAttempt();
          media = null;
          joinedRoom = null;
          transcriptionReasons.clear();
          void releaseTranscription();
          fail(channelId, resume, reason, removed);
        },
      },
    });
  }

  function clearPendingEnd() {
    if (pendingEnd) clearTimeout(pendingEnd.timer);
    pendingEnd = null;
  }

  function finishEnd() {
    clearPendingEnd();
    state.set(IDLE_CALL);
    onMeetingEnded();
  }

  // Chime can stop before Slack publishes the room's final timestamps and thread.
  function handleEnd(room: JoinedRoom, end?: NonNullable<ReturnType<typeof endedRoom>>) {
    if (!pendingEnd) {
      const { muted, cameraOn, multiDevice, audioOnly } = state.get();
      const resume = { muted: muted || !!mutePress?.unmuted, cameraOn: cameraOn && !audioOnly, multiDevice };
      mutePress = null;
      nextAttempt();
      const session = media;
      media = null;
      joinedRoom = null;
      transcriptionReasons.clear();
      void releaseTranscription();
      pings.set([]);
      const stopped = session?.stop().catch((error) => log.add('warn', describeError(error))) ?? Promise.resolve();
      pendingEnd = { room, resume, stopped, timer: setTimeout(finishEnd, 5000) };
    }
    if (!autoRejoin() || end?.atLimit === false) return finishEnd();
    const { resume, stopped } = pendingEnd;
    if (!end?.atLimit || !end.threadTs) {
      state.set({
        ...IDLE_CALL,
        status: 'joining',
        rejoining: true,
        channelId: room.channelId,
        roomId: room.callId,
        localUserId: room.team.userId,
        muted: resume.muted,
        multiDevice: resume.multiDevice,
      });
      return;
    }
    if (!canRestart(room.callId)) return finishEnd();
    clearPendingEnd();
    return join(room.channelId, resume, { room, threadTs: end.threadTs, stopped });
  }

  function roomEnded(value: unknown) {
    const room = joinedRoom ?? pendingEnd?.room;
    if (!room) return;
    const end = endedRoom(value, room.callId, room.channelId);
    if (end) return handleEnd(room, end);
  }

  function fail(channelId: string, options: JoinOptions, message: string, removed = false) {
    retryJoin = () => join(channelId, options);
    state.set({ ...IDLE_CALL, status: 'failed', channelId, message, canRetry: true, removed });
  }

  async function retry(): Promise<void> {
    const { status, canRetry } = state.get();
    if (status === 'failed' && canRetry) await retryJoin?.();
  }

  /** Connects again from scratch, with fresh audio. Slack isn't told you left, so a huddle with only you in it stays open. */
  async function rejoin(): Promise<void> {
    const { status, channelId, multiDevice, muted, roomId } = state.get();
    if (status !== 'connected') return;
    const resume = { muted: muted || !!mutePress?.unmuted, multiDevice, roomId };
    const session = media;
    media = null;
    transcriptionReasons.clear();
    void releaseTranscription();
    const stopped = session?.stop().catch((error) => log.add('warn', describeError(error))) ?? Promise.resolve();
    log.add('info', 'rejoining for fresh audio');
    await join(channelId, { ...resume, stopped });
  }

  /** Joins (or starts) the huddle in a conversation. Failures end up in `state.message`. */
  async function join(
    channelId: string,
    options: JoinOptions = {},
    restart?: { room: JoinedRoom; threadTs: string; stopped: Promise<void> },
  ): Promise<void> {
    if (closed) return;
    const { muted = false, cameraOn = false, multiDevice = false } = options;
    const current = state.get();
    const busy = !restart && !options.stopped && (current.status === 'joining' || current.status === 'connected');
    if (busy && current.channelId === channelId) return;
    if (busy) {
      const left = leave();
      const expected = attempt;
      await left;
      // Left, switched off or joined somewhere else while hanging up.
      if (attempt !== expected) return;
    }
    mutePress = null;
    const thisAttempt = nextAttempt();
    const { signal } = (joinAbort = new AbortController());
    // Each attempt gets a fresh log, so what you copy is about this call.
    if (!restart && !options.stopped) log.clear();
    log.add(
      'info',
      `joining the huddle in ${channelId}${muted ? ' (muted)' : ''}${multiDevice ? ' alongside your other devices' : ''}`,
    );
    const candidates = restart ? [restart.room.team] : teams();
    log.add('info', `rooms.join, trying teams: ${candidates.map((candidate) => candidate.id).join(', ') || '(none)'}`);
    const request = () =>
      joinWithFallback<RoomsJoinResponse>(candidates, 'rooms.join', {
        channel_id: channelId,
        ...(restart && { thread_ts: restart.threadTs }),
        regions: preferredHuddleRegion(timeZone()),
        // Without it, Slack moves the huddle off your other devices.
        ...(multiDevice && { multidevice: true }),
      });
    // Before showing the call, which takes a moment, unless it might turn out there's nothing to join.
    const direct = !restart && !options.roomId;
    const microphone = direct
      ? prepareMedia?.({ audioInputId: preferences.get().audioInputId, noiseSuppression, autoGain, signal })
      : undefined;
    const requested = direct ? request() : null;
    requested?.catch(() => {});
    availableTiles = [];
    state.set({
      ...IDLE_CALL,
      status: 'joining',
      channelId,
      multiDevice,
      rejoining: !!restart || !!options.stopped,
      ...(restart && { muted, localUserId: restart.room.team.userId, roomId: restart.room.callId }),
    });
    pings.set([]);
    // Set once rooms.join has handed out an attendee: from then on Slack counts us in.
    let room: JoinedRoom | null = null;
    try {
      // Your photo while connecting; rooms.join confirms which team (and so which you) it was.
      if (candidates[0])
        state.update((joining) => ({ ...joining, localUserId: joining.localUserId || candidates[0].userId }));
      if (options.roomId) {
        const info = await joinWithFallback<{ room?: unknown }>(candidates, 'screenhero.rooms.info', {
          room: options.roomId,
        });
        if (thisAttempt !== attempt) return;
        if (roomHasEnded(info.result.room)) {
          joinedRoom = null;
          log.add('info', `room ${options.roomId} has ended`);
          state.set({ ...IDLE_CALL, status: 'failed', channelId, message: 'This huddle has ended.' });
          return;
        }
      }
      let joined = await (requested ?? request());
      const joinedId = () => joined.result.call?.call_id ?? joined.result.huddle?.id ?? '';
      if (restart && joinedId() === restart.room.callId) {
        if (thisAttempt !== attempt) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (thisAttempt !== attempt) return;
        if (!autoRejoin()) return finishEnd();
        joined = await request();
      }
      const roomId = joinedId();
      if (restart && (!roomId || roomId === restart.room.callId))
        throw new Error('Slack did not start a new huddle in this thread.');
      log.add('info', `rooms.join ok with team ${joined.team.id}: room ${roomId || '(no id)'}`);
      if (thisAttempt === attempt) state.update((joining) => ({ ...joining, localUserId: joined.team.userId }));
      const credentials = credentialsFrom(joined.result);
      logCredentials(credentials);
      const attendeeId = typeof credentials.attendee.AttendeeId === 'string' ? credentials.attendee.AttendeeId : '';
      if (thisAttempt === attempt) state.update((joining) => ({ ...joining, localAttendeeId: attendeeId }));
      if (roomId && attendeeId) room = { team: joined.team, channelId, callId: roomId, attendeeId };
      if (restart) {
        const thread = joined.result.huddle?.thread_root_ts;
        if (thread && thread !== restart.threadTs) throw new Error('Slack returned a huddle in a different thread.');
        await restart.stopped;
      }
      // Old and new would otherwise share one audio engine, stuck or not.
      await options.stopped;
      if (thisAttempt !== attempt) {
        if (room) await tellSlackWeLeft(room, 'user_initiated');
        return;
      }
      const startedWith = noiseSuppression;
      const session = await connectMedia(
        credentials,
        joined.team.userId,
        thisAttempt,
        muted,
        roomId,
        signal,
        microphone?.capture,
      );
      if (thisAttempt !== attempt) {
        log.add('info', 'left while audio was connecting; hanging up');
        await session.stop();
        if (room) await tellSlackWeLeft(room, 'user_initiated');
        return;
      }
      media = session;
      session.setVideoStats?.(videoStats);
      joinedRoom = room;
      if (muted) session.setMuted(true);
      log.add('info', 'audio connected');
      const mediaRegion = typeof credentials.meeting.MediaRegion === 'string' ? credentials.meeting.MediaRegion : '';
      // update, not set: tiles and participants may have arrived while connecting.
      state.update((connecting) => ({
        ...connecting,
        status: 'connected',
        rejoining: false,
        roomId,
        mediaRegion,
        muted: connecting.muted || muted,
        connectedAt: Date.now(),
      }));
      // The setting may have changed while audio was connecting.
      if (noiseSuppression !== startedWith)
        session
          .setNoiseSuppression(noiseSuppression)
          .catch((error) => log.add('warn', `switching noise suppression failed: ${describeError(error)}`));
      if (cameraOn) {
        try {
          await toggleVideoSource('cameraOn');
        } catch (error) {
          log.add('warn', `starting the camera failed: ${describeError(error)}`);
          if (thisAttempt === attempt) onCameraFailed?.(error);
        }
      }
    } catch (error) {
      if (thisAttempt === attempt) log.add('error', `join failed: ${describeError(error)}`);
      else log.add('info', 'left while audio was connecting; hanging up');
      // Slack already counts us in after a successful rooms.join; don't leave a ghost participant.
      if (thisAttempt === attempt) {
        room ??= joinedRoom;
        joinedRoom = null;
      }
      if (room) await tellSlackWeLeft(room, 'user_initiated');
      if (thisAttempt === attempt) {
        fail(channelId, options, `Couldn't join the huddle: ${(error as Error).message}`);
      }
    } finally {
      microphone?.stop();
    }
  }

  /** Logs which Chime meeting we're connecting to, without the attendee's join token. */
  function logCredentials({ meeting, attendee }: ChimeCredentials): void {
    if (typeof attendee.JoinToken === 'string') log.redact(attendee.JoinToken);
    const placement = (meeting.MediaPlacement ?? {}) as Record<string, unknown>;
    log.add(
      'info',
      `Chime meeting ${String(meeting.MeetingId)} in ${String(meeting.MediaRegion)}, attendee ${String(attendee.AttendeeId)}, ` +
        `signaling ${String(placement.SignalingUrl ?? '(none)')}, capabilities ${JSON.stringify(attendee.Capabilities ?? null)}`,
    );
  }

  /** Hangs up. `keepalive` is for page unload, so rooms.leave still reaches Slack. */
  async function leave({ keepalive = false }: { keepalive?: boolean } = {}): Promise<void> {
    const room = joinedRoom;
    mutePress = null;
    clearPendingEnd();
    nextAttempt();
    const session = media;
    media = null;
    joinedRoom = null;
    transcriptionReasons.clear();
    state.set(IDLE_CALL);
    pings.set([]);
    try {
      await session?.stop();
    } catch (error) {
      log.add('warn', `stopping huddle audio failed: ${describeError(error)}`);
      console.warn(`[slick] [Better Huddles] stopping huddle audio failed: ${(error as Error).message}`);
    }
    await Promise.all([
      releaseTranscription(keepalive),
      room && tellSlackWeLeft(room, keepalive ? 'unload' : 'user_initiated', keepalive),
    ]);
  }

  /** Leaves for good: nothing can join after the plugin is turned off. */
  function close(): Promise<void> {
    closed = true;
    return leave();
  }

  /** Closes the "couldn't join" / "huddle ended" notice. */
  function dismiss(): void {
    if (state.get().status === 'failed') state.set(IDLE_CALL);
  }

  function toggleSticker(value: Sticker) {
    const current = state.get();
    if (current.status !== 'connected' || !media) return;
    media.setSticker(current.stickers.get(current.localAttendeeId) === value ? null : value);
  }

  function toggleMute(): void {
    const current = state.get();
    if (current.status !== 'connected' || current.micHint || !media) return;
    mutePress = null;
    media.setMuted(!current.muted);
    state.set({ ...current, muted: !current.muted });
  }

  function pressMuteKey(started: number) {
    if (mutePress) return;
    const { muted } = state.get();
    toggleMute();
    if (state.get().muted === muted) return;
    const press = { started, unmuted: muted };
    mutePress = press;
    onKeyboardMute?.(!muted);
    return (ended: number | 'cancel') => {
      if (mutePress === press) releaseMuteKey(ended);
    };
  }

  function releaseMuteKey(ended: number | 'cancel') {
    const press = mutePress;
    mutePress = null;
    if (!press?.unmuted || state.get().muted || (ended !== 'cancel' && ended - press.started < MUTE_HOLD_MS)) return;
    toggleMute();
    if (state.get().muted) onKeyboardMute?.(true);
  }

  /** Camera / screen share on↔off. Throws a user-readable error (permission denied, picker cancelled…). */
  async function toggleVideoSource(source: 'cameraOn' | 'screenSharing'): Promise<void> {
    const current = state.get();
    if (current.status !== 'connected' || !media) return;
    if (current.audioOnly) return;
    const epoch = videoEpoch;
    const enabled = !current[source];
    const thisAttempt = attempt;
    await (source === 'cameraOn' ? media.setCamera(enabled) : media.setScreenShare(enabled));
    if (thisAttempt !== attempt) return;
    if (epoch !== videoEpoch) {
      if (enabled) await (source === 'cameraOn' ? media.setCamera(false) : media.setScreenShare(false));
      return;
    }
    state.update((latest) => ({ ...latest, [source]: enabled }));
  }

  /** Asks Slack to transcribe while any reason wants it and you're in the room; releases it otherwise. */
  async function reconcileTranscription(): Promise<void> {
    for (;;) {
      const room = joinedRoom;
      const wanted = !!room && transcriptionReasons.size > 0;
      if (wanted && transcribedRoom !== room) {
        await releaseTranscription();
        try {
          await post(room.team, 'rooms.startTranscription', { call_id: room.callId });
        } catch (error) {
          log.add('warn', `rooms.startTranscription failed: ${describeError(error)}`);
          throw error;
        }
        transcribedRoom = room;
        log.add('info', `rooms.startTranscription ok for ${room.callId}`);
        if (joinedRoom === room) state.update((latest) => ({ ...latest, transcriptionRequested: true }));
        // Left, or stopped wanting it, while Slack was answering: the next pass releases it.
        continue;
      }
      if (!wanted && transcribedRoom) {
        await releaseTranscription();
        continue;
      }
      return;
    }
  }

  /** One request or release at a time, so Slack's count of who asked stays right. */
  function syncTranscription(): Promise<void> {
    const run = transcriptionSync.then(reconcileTranscription);
    transcriptionSync = run.catch(() => {});
    return run;
  }

  /** Wants (or stops wanting) transcription for one reason. Throws a user-readable error if Slack refuses. */
  async function setTranscriptionWanted(reason: TranscriptionReason, wanted: boolean): Promise<void> {
    if (wanted && (state.get().status !== 'connected' || !joinedRoom)) return;
    if (wanted) transcriptionReasons.add(reason);
    else transcriptionReasons.delete(reason);
    try {
      await syncTranscription();
    } catch (error) {
      transcriptionReasons.delete(reason);
      throw error;
    }
  }

  /** Captions over the call on/off. Turning them on throws a user-readable error if Slack refuses. */
  async function toggleCaptions(): Promise<void> {
    const current = state.get();
    const room = joinedRoom;
    if (current.status !== 'connected' || !room) return;
    const enabled = !current.captionsOn;
    state.update((latest) => ({ ...latest, captionsOn: enabled, captionsSince: enabled ? Date.now() : 0 }));
    if (!enabled) onCaptionsChosen(false);
    try {
      await setTranscriptionWanted('overlay', enabled);
      if (enabled && state.get().captionsOn) onCaptionsChosen(true);
    } catch (error) {
      if (joinedRoom === room) state.update((latest) => ({ ...latest, captionsOn: false, captionsSince: 0 }));
      throw error;
    }
  }

  function updatePreferences(change: Partial<CallPreferences>): void {
    preferences.update((current) => ({ ...current, ...change }));
    savePreferences(preferences.get());
  }

  async function selectAudioDevice(kind: 'input' | 'output', deviceId: string): Promise<void> {
    const session = media;
    const thisAttempt = attempt;
    if (!session && state.get().status !== 'joining')
      return updatePreferences(kind === 'input' ? { audioInputId: deviceId } : { audioOutputId: deviceId });
    if (state.get().status !== 'connected' || !session) return;
    await (kind === 'input' ? session.setAudioInput(deviceId) : session.setAudioOutput(deviceId));
    if (thisAttempt !== attempt) return;
    updatePreferences(kind === 'input' ? { audioInputId: deviceId } : { audioOutputId: deviceId });
  }

  /** Applies the noise suppression setting, live if you're in a call. */
  async function setNoiseSuppression(mode: NoiseSuppression): Promise<void> {
    if (mode === noiseSuppression) return;
    noiseSuppression = mode;
    if (state.get().status === 'connected') await media?.setNoiseSuppression(mode);
  }

  /** What your video is made of, from the saved choices. */
  function currentPlan(choices: CallPreferences = preferences.get()): VideoPlan {
    return videoPlan(choices, backgroundImages());
  }

  /**
   * Changes the camera, background or effect, live if your video is on. Throws
   * (ShaderCompileError, a camera error…) without saving the change if the video couldn't follow.
   */
  async function setVideoChoice(
    change: Partial<Pick<CallPreferences, 'videoInputId' | 'background' | 'effectId' | 'effects'>>,
  ) {
    const next = { ...preferences.get(), ...change };
    const session = media;
    if (state.get().status === 'connected' && session) await session.setVideoPlan(currentPlan(next));
    updatePreferences(change);
  }

  /** Saves a new effect (a copy of a built-in, or of one of yours) and uses it. */
  async function saveNewEffect(name: string, source: string): Promise<string> {
    const { effects, effect } = addEffect(preferences.get().effects, name, source);
    await setVideoChoice({ effects, effectId: effect.id });
    return effect.id;
  }

  /** Saves changes to one of your effects, and uses it. */
  const saveEffect = (id: string, name: string, source: string) =>
    setVideoChoice({ effects: updateEffect(preferences.get().effects, id, name, source), effectId: id });

  /** Deletes one of your effects; if it's the one in use, your video goes back to no effect. */
  async function removeEffect(id: string): Promise<void> {
    const current = preferences.get();
    await setVideoChoice({
      effects: deleteEffect(current.effects, id),
      effectId: current.effectId === id ? null : current.effectId,
    });
  }

  /** After your background images change: a removed one in use is dropped. */
  function backgroundImagesChanged(): void {
    const session = media;
    if (state.get().status === 'connected' && session)
      session
        .setVideoPlan(currentPlan())
        .catch((error) => log.add('warn', `updating your background failed: ${describeError(error)}`));
  }

  return {
    state,
    annotations,
    /** Your recent pings, oldest first. */
    pings,
    /** Devices and video choices, kept across calls. */
    preferences,
    /** This attempt's log, for the call window's "Copy logs". */
    log,
    join,
    retry,
    rejoin,
    roomEnded,
    leave,
    close,
    dismiss,
    joinedTeam: () => joinedRoom?.team ?? null,
    toggleMute,
    pressMuteKey,
    releaseMuteKey,
    togglePin(attendeeId: string) {
      const s = state.get();
      if (s.status !== 'connected' || !attendeeId) return;
      if (attendeeId !== s.localAttendeeId && !s.attendees.some((a) => a.attendeeId === attendeeId)) return;
      const pinnedAttendees = new Set(s.pinnedAttendees);
      if (!pinnedAttendees.delete(attendeeId)) pinnedAttendees.add(attendeeId);
      state.set({ ...s, pinnedAttendees });
    },
    requestMute(target: string) {
      const s = state.get();
      if (s.status === 'connected' && target !== s.localAttendeeId && s.attendees.some((a) => a.attendeeId === target))
        media?.sendPeer?.({ kind: 'mute', target });
    },
    react(reaction: Reaction) {
      const s = state.get();
      if (s.status !== 'connected' || !media?.sendPeer) return;
      media.sendPeer(reaction);
      onReaction?.(s.localUserId, reaction);
    },
    setVideoStats: (enabled: boolean) => {
      videoStats = enabled;
      media?.setVideoStats?.(enabled);
    },
    async toggleAudioOnly() {
      const current = state.get();
      if (!media || current.status !== 'connected') return;
      const audioOnly = !current.audioOnly;
      const session = media;
      const epoch = ++videoEpoch;
      session.setAudioOnly?.(audioOnly);
      state.update((s) => ({ ...s, audioOnly, tiles: audioOnly ? [] : availableTiles }));
      if (!audioOnly) return;
      const stop = async (source: 'cameraOn' | 'screenSharing') => {
        await (source === 'cameraOn' ? session.setCamera(false) : session.setScreenShare(false));
        if (media === session) state.update((s) => ({ ...s, [source]: false }));
      };
      try {
        await Promise.all([stop('cameraOn'), stop('screenSharing')]);
      } catch (e) {
        if (media === session && epoch === videoEpoch) {
          session.setAudioOnly?.(false);
          state.update((s) => ({ ...s, audioOnly: false, tiles: availableTiles }));
        }
        throw e;
      }
    },
    toggleHand: () => toggleSticker('raised_hand'),
    toggleSticker,
    selectAudioInput: (deviceId: string) => selectAudioDevice('input', deviceId),
    selectAudioOutput: (deviceId: string) => selectAudioDevice('output', deviceId),
    /** Remembers devices for the next call without switching this one. */
    setDevicePreferences: (
      change: Partial<Pick<CallPreferences, 'audioInputId' | 'audioOutputId' | 'videoInputId' | 'noiseSuppressionOn'>>,
    ) => updatePreferences(change),
    setNoiseSuppression,
    setAutoGain: (value: boolean) => {
      autoGain = value;
      return media?.setAutoGain?.(value);
    },
    /** Your microphone's level (0..1) while in a call, muted or not; returns a function that stops it. */
    watchInputLevel: (onLevel: (level: number) => void) =>
      state.get().status === 'connected' && media ? media.watchInputLevel(onLevel) : () => {},
    toggleCaptions,
    /** The Captions page wants transcription while it's open, so it isn't empty. */
    setTranscriptionWanted,
    toggleCamera: () => toggleVideoSource('cameraOn'),
    toggleScreenShare: () => toggleVideoSource('screenSharing'),
    videoPlan: () => currentPlan(),
    selectVideoInput: (deviceId: string) => setVideoChoice({ videoInputId: deviceId }),
    setBackground: (background: string) => setVideoChoice({ background }),
    setEffect: (effectId: string | null) => setVideoChoice({ effectId }),
    saveNewEffect,
    saveEffect,
    removeEffect,
    backgroundImagesChanged,
    /** Attaches a <video> to a tile from `state.tiles`; call `unbindTile` when the element goes away. */
    bindTile: (tileId: number, element: HTMLVideoElement) => media?.bindTile(tileId, element),
    unbindTile: (tileId: number) => media?.unbindTile(tileId),
    /** A tile's stream, for showing it in a second place (the sidebar card while the stage is popped out). */
    tileStream: (tileId: number) => media?.tileStream(tileId) ?? null,
    /** How tall video is on screen in one place (`source`); Chime gets the tallest, 0 = not visible anywhere. */
    setVideoDisplayHeight: (cssPixels: number, source = 'stage') => {
      displayHeights.set(source, cssPixels);
      media?.setVideoDisplayHeight(Math.max(0, ...displayHeights.values()));
    },
  };
}

export type HuddleCall = ReturnType<typeof createHuddleCall>;
