import { openMicrophoneEarly, type EarlyMicrophone, type Microphone } from './earlyMicrophone.ts';
import type { Sticker } from './stickers.ts';
import type { PeerEvent, PeerMessage } from './peer.ts';
import type { TranscriptionStatus, TranscriptResult } from '../captions.ts';
import type { VideoPlan } from './videoEffects.ts';
import type { AudioProcessing, NoiseSuppression } from './voiceFocus.ts';

/**
 * The media side of a huddle (audio, camera, screen share). Slack hands
 * rooms.join callers an AWS Chime meeting + attendee (`call.free_willy`); the
 * browser connects to Chime directly with them.
 */

/** Chime CreateMeeting / CreateAttendee objects, passed through untouched to the SDK. */
export interface ChimeCredentials {
  meeting: Record<string, unknown>;
  attendee: Record<string, unknown>;
}

/** One connection to the call: someone on two devices is two attendees. */
export interface CallAttendee {
  attendeeId: string;
  userId: string;
}

/** Someone whose connection dropped and may come back; `index` is their place among everyone. */
export interface DroppedAttendee extends CallAttendee {
  index: number;
}

/** How well your connection to the call is doing; reconnecting is reported separately. */
export type ConnectionHealth = 'good' | 'poor' | 'bad';

/** One ping (WebRTC round-trip time) reading. */
export interface PingSample {
  at: number;
  ms: number;
}

export interface MediaCallbacks {
  onMicUnavailable: (hint: string) => void;
  onMicSelected: (deviceId: string) => void;
  onPeerEvent?: (event: PeerEvent) => void;
  /** Attendee ids currently talking (including yours). */
  onSpeaking: (attendeeIds: Set<string>) => void;
  /** The attendee Chime's active-speaker detection says has the floor, or null when it's quiet. */
  onActiveSpeaker: (attendeeId: string | null) => void;
  /** Attendee ids whose microphone is muted (as Chime reports it). */
  onMutedChanged: (attendeeIds: Set<string>) => void;
  onStickersChanged: (stickers: Map<string, Sticker>) => void;
  /**
   * The connection dropped or Chime ended the meeting; `reason` is for the user.
   * `removed`: nothing broke, you joined on another device or someone took you out.
   */
  onEnded: (reason: string, meetingEnded?: boolean, removed?: boolean) => void;
  /** Video tiles (cameras and screen shares, yours included) after any change. */
  onTilesChanged: (tiles: VideoTile[]) => void;
  /** Your screen share stopped on its own (e.g. the browser's "Stop sharing" button). */
  onScreenShareEnded: () => void;
  /** Attendees connected to the call's audio, in join order (you included). */
  onParticipantsChanged: (attendees: CallAttendee[], dropped?: DroppedAttendee[]) => void;
  /** A caption result from the meeting's transcription, sent whenever anyone in the huddle has captions on. */
  onTranscript: (result: TranscriptResult) => void;
  /** The meeting's transcription started, stopped, failed… */
  onTranscriptionStatus: (status: TranscriptionStatus) => void;
  /** The connection dropped and Chime is getting it back (true), or got it back (false). */
  onReconnecting: (reconnecting: boolean) => void;
  /** Connected, but no audio from you is going out. */
  onAudioStalled: (stalled: boolean) => void;
  onConnectionHealth: (health: ConnectionHealth) => void;
  /** Your latest ping in milliseconds, about once a second. */
  onPing: (ms: number) => void;
  /** Which noise suppression your microphone is running through, after any change. */
  onAudioProcessing: (processing: AudioProcessing) => void;
}

/** One video stream to show. `tileId` is what `bindTile` attaches a <video> to. */
export interface VideoTile {
  tileId: number;
  /** Slack user the video belongs to; null when Chime's attendee id can't be mapped. */
  userId: string | null;
  /** The attendee (device) it comes from; a screen share's is its sharer's. */
  attendeeId?: string | null;
  isLocal: boolean;
  /** A screen share rather than a camera. */
  isContent: boolean;
  /** Its picture is frozen: the connection is too slow for it, or it's still on its way back. */
  paused?: boolean;
}

export interface MediaSession {
  setSticker: (sticker: Sticker | null) => void;
  setMuted: (muted: boolean) => void;
  setAudioInput: (deviceId: string) => Promise<void>;
  setAudioOutput: (deviceId: string) => Promise<void>;
  /** Switches noise suppression live; Voice Focus falls back to the browser's when it can't run. */
  sendPeer?: (message: PeerMessage) => void;
  setAudioOnly?: (enabled: boolean) => void;
  setVideoStats?: (enabled: boolean) => void;
  setAutoGain?: (value: boolean) => Promise<void>;
  setNoiseSuppression: (mode: NoiseSuppression) => Promise<void>;
  /** Your microphone's level (0..1), muted or not, until the returned function is called. */
  watchInputLevel: (onLevel: (level: number) => void) => () => void;
  /** Turns your video on/off; rejects with a user-readable error (e.g. permission denied). */
  setCamera: (enabled: boolean) => Promise<void>;
  /**
   * Changes what your video is made of (camera, background, effect), live if it's on.
   * Rejects (ShaderCompileError, a camera error…) leaving the previous video running.
   */
  setVideoPlan: (plan: VideoPlan) => Promise<void>;
  /** Starts (after the browser's screen picker) or stops sharing your screen. */
  setScreenShare: (enabled: boolean) => Promise<void>;
  bindTile: (tileId: number, element: HTMLVideoElement) => void;
  unbindTile: (tileId: number) => void;
  /** The tile's current stream, for a second <video> (Chime binds each tile to one element). */
  tileStream: (tileId: number) => MediaStream | null;
  /** How tall (CSS px) video tiles are on screen, so only that much resolution is downloaded; 0 = not visible. */
  setVideoDisplayHeight: (cssPixels: number) => void;
  stop: () => Promise<void>;
}

export interface MediaSessionOptions {
  /** Opens the microphone; prepareMedia's has already started. */
  microphone?: Microphone;
  capture?: import('./shareAudio.ts').Capture;
  audioInputId?: string;
  audioOutputId?: string;
  autoGain?: boolean;
  noiseSuppression?: NoiseSuppression;
  /** What your video is made of once the camera is turned on. */
  videoPlan: VideoPlan;
  credentials: ChimeCredentials;
  roomId: string;
  /** Your Slack user id, for your own speaking indicator. */
  localUserId: string;
  callbacks: MediaCallbacks;
  /** Mute the mic before audio starts, so a muted join never sends any audio. */
  startMuted?: boolean;
  /** Aborted when you leave before audio connects: the microphone stops and the factory rejects. */
  signal?: AbortSignal;
  /** Receives the Chime SDK's log lines for the copyable call log. */
  log?: (level: 'debug' | 'info' | 'warn' | 'error', message: string) => void;
}

/** Connects and resolves once audio is flowing; rejects with a user-readable error otherwise. */
export type MediaSessionFactory = (options: MediaSessionOptions) => Promise<MediaSession>;

// Chime reports volume 0..1; above this someone is audibly talking.
const SPEAKING_VOLUME = 0.15;

/** A set of user ids that reports a copy of itself only when membership actually changes. */
function createReportedSet(onChange: (userIds: Set<string>) => void) {
  const members = new Set<string>();
  return (userId: string, isMember: boolean): void => {
    if (members.has(userId) === isMember) return;
    if (isMember) members.add(userId);
    else members.delete(userId);
    onChange(new Set(members));
  };
}

/**
 * Tracks who's speaking (and who's muted) from per-attendee volume readings,
 * reporting only changes; volume callbacks fire many times a second.
 * `muted: null` means Chime didn't say, so the muted state is left as it was.
 */
export function createSpeakingTracker(
  onSpeaking: (attendeeIds: Set<string>) => void,
  onMuted: (attendeeIds: Set<string>) => void = () => {},
) {
  const setSpeaking = createReportedSet(onSpeaking);
  const setMuted = createReportedSet(onMuted);

  return {
    update(attendeeId: string, volume: number | null, muted: boolean | null = null): void {
      if (muted !== null) setMuted(attendeeId, muted);
      setSpeaking(attendeeId, !muted && (volume ?? 0) > SPEAKING_VOLUME);
    },
    remove(attendeeId: string): void {
      setSpeaking(attendeeId, false);
      setMuted(attendeeId, false);
    },
  };
}

// Audio starts to lag noticeably from about here.
export const POOR_PING_MS = 250;
const BAD_PING_MS = 500;

/**
 * Rates your connection from Chime's local signal strength (0..1), its
 * connection-quality callbacks and the latest ping, reporting only changes.
 */
export function createConnectionHealthTracker(onChange: (health: ConnectionHealth) => void) {
  let localSignal = 1;
  let network: ConnectionHealth = 'good';
  let pingMs: number | null = null;
  let last: ConnectionHealth = 'good';
  const report = () => {
    let next: ConnectionHealth = 'good';
    if (localSignal <= 0 || network === 'bad' || (pingMs !== null && pingMs >= BAD_PING_MS)) next = 'bad';
    else if (localSignal < 1 || network === 'poor' || (pingMs !== null && pingMs >= POOR_PING_MS)) next = 'poor';
    if (next === last) return;
    last = next;
    onChange(next);
  };
  return {
    setLocalSignal(strength: number): void {
      localSignal = strength;
      report();
    },
    setNetwork(state: ConnectionHealth): void {
      network = state;
      report();
    },
    setPing(ms: number): void {
      pingMs = ms;
      report();
    },
  };
}

// Chime's screen share joins as a second attendee with this suffix; it isn't a separate person.
export const CONTENT_ATTENDEE_SUFFIX = '#content';

/** The attendee a screen share belongs to (its own attendee id ends in #content). */
export function sharerAttendeeId(attendeeId: string): string {
  return attendeeId.endsWith(CONTENT_ATTENDEE_SUFFIX)
    ? attendeeId.slice(0, -CONTENT_ATTENDEE_SUFFIX.length)
    : attendeeId;
}

/** How long someone whose connection dropped keeps their place before they count as gone. */
export const DROPPED_GRACE_MS = 30_000;

/**
 * Who's in the call, from Chime attendee presence: each device separately, as
 * Slack shows them, in join order. Reports only real changes.
 */
export function createParticipantTracker(onChange: MediaCallbacks['onParticipantsChanged']) {
  const people: (CallAttendee & { timer?: ReturnType<typeof setTimeout> })[] = [];
  const report = () =>
    onChange(
      people.filter(({ timer }) => !timer).map(({ attendeeId, userId }) => ({ attendeeId, userId })),
      people.flatMap(({ attendeeId, userId, timer }, index) => (timer ? [{ attendeeId, userId, index }] : [])),
    );
  const find = (attendeeId: string) => people.findIndex((person) => person.attendeeId === attendeeId);
  const remove = (attendeeId: string) => {
    const index = find(attendeeId);
    if (index === -1) return;
    clearTimeout(people.splice(index, 1)[0].timer);
    report();
  };

  return {
    update(attendeeId: string, userId: string, present: boolean, dropped = false): void {
      if (attendeeId.endsWith(CONTENT_ATTENDEE_SUFFIX)) return;
      let index = find(attendeeId);
      if (!present) {
        if (!dropped) return remove(attendeeId);
        if (index === -1 || people[index].timer) return;
        people[index].timer = setTimeout(() => remove(attendeeId), DROPPED_GRACE_MS);
        return report();
      }
      // Rejoining can hand out a new attendee id.
      if (index === -1) index = people.findIndex((person) => person.timer && person.userId === userId);
      const known = people[index];
      if (known && !known.timer && known.userId === userId) return;
      clearTimeout(known?.timer);
      people.splice(known ? index : people.length, 1, { attendeeId, userId });
      report();
    },
    stop(): void {
      for (const { timer } of people) clearTimeout(timer);
    },
  };
}

/**
 * Keeps the current set of video tiles and reports it after every change,
 * screen shares first (they're what people want to look at), then cameras.
 */
export function createTileTracker(onChange: (tiles: VideoTile[]) => void) {
  const tiles = new Map<number, VideoTile>();
  const report = () =>
    onChange(
      [...tiles.values()].toSorted(
        (first, second) => Number(second.isContent) - Number(first.isContent) || first.tileId - second.tileId,
      ),
    );

  return {
    upsert(tile: VideoTile): void {
      const previous = tiles.get(tile.tileId);
      if (
        previous &&
        previous.userId === tile.userId &&
        previous.attendeeId === tile.attendeeId &&
        previous.isLocal === tile.isLocal &&
        previous.isContent === tile.isContent &&
        previous.paused === tile.paused
      )
        return;
      tiles.set(tile.tileId, tile);
      report();
    },
    remove(tileId: number): void {
      if (tiles.delete(tileId)) report();
    },
    clear(): void {
      if (tiles.size === 0) return;
      tiles.clear();
      report();
    },
  };
}

/** The parts of Chime's VideoTileState that decide whether a tile has video to show. */
export interface ChimeTileSnapshot {
  tileId: number | null;
  localTile: boolean;
  boundAttendeeId: string | null;
  boundVideoStream: MediaStream | null;
}

/**
 * Whether a Chime tile should get a <video> in the UI. Deliberately not Chime's
 * `active` flag: that also requires a <video> to be bound already, and we only
 * create (and bind) one for tiles we show, so `active` would hide every tile.
 * Paused / poor-connection tiles stay up (they show their last frame).
 */
export function tileHasVideo(state: ChimeTileSnapshot): boolean {
  return (
    state.tileId !== null && Boolean(state.boundVideoStream) && (state.localTile || Boolean(state.boundAttendeeId))
  );
}

/**
 * What Slack's Chime attendee is allowed to do with video. Capabilities are
 * optional in Chime (absent = send + receive); we've never seen Slack's values,
 * so anything unrecognised is treated as allowed and left to Chime to enforce.
 */
export function videoCapabilities(attendee: Record<string, unknown>): { canSend: boolean; canReceive: boolean } {
  const video = (attendee.Capabilities as { Video?: unknown } | undefined)?.Video;
  return { canSend: video !== 'None' && video !== 'Receive', canReceive: video !== 'None' && video !== 'Send' };
}

export type MediaDevice = 'microphone' | 'camera' | 'screen';

const DEVICE_HINTS: Record<MediaDevice, { blocked: string; missing: string }> = {
  microphone: {
    blocked: 'Microphone access was blocked. Check your permissions.',
    missing: 'No microphone was found. Plug one in to talk.',
  },
  camera: {
    blocked: 'Camera access was blocked. Check your permissions.',
    missing: 'No camera found.',
  },
  screen: {
    blocked: 'Screen sharing was cancelled or blocked.',
    missing: 'No windows or screens available.',
  },
};

/** Turns getUserMedia / getDisplayMedia failures into messages that say what to do. */
export function mediaDeviceError(device: MediaDevice, error: unknown): Error {
  const name = (error as Error)?.name;
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'AbortError')
    return new Error(DEVICE_HINTS[device].blocked);
  if (name === 'NotFoundError') return new Error(DEVICE_HINTS[device].missing);
  return new Error(`Couldn't start the ${device}: ${(error as Error)?.message ?? String(error)}`);
}

/**
 * Slack's Chime ExternalUserId format isn't documented; we take the first
 * Slack-looking user id in it (it may be bare "U123" or prefixed/suffixed).
 */
export function slackUserIdFromExternalId(externalUserId: string | undefined): string | null {
  const match = /(?:^|[^A-Z0-9])([UW][A-Z0-9]{2,})(?=$|[^A-Z0-9])/.exec(externalUserId ?? '');
  return match ? match[1] : null;
}

/** Loads the Chime SDK session; kept behind an import so tests of this file never pull in the SDK. */
/** Starts what a call needs while Slack is still answering the join. */
export function prepareMedia(options: Parameters<typeof openMicrophoneEarly>[0]): EarlyMicrophone {
  void import('./chimeMedia.ts').catch(() => {});
  return openMicrophoneEarly(options);
}

export const createMediaSession: MediaSessionFactory = async (options) => {
  const { createChimeMediaSession } = await import('./chimeMedia.ts');
  return createChimeMediaSession(options);
};
