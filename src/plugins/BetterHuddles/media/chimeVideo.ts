import {
  VideoPreference,
  VideoPreferences,
  type AudioVideoFacade,
  type ContentShareObserver,
  type VideoPriorityBasedPolicy,
  type VideoTileState,
} from './chimeSdk.ts';
import {
  summarizeVideoStats,
  TARGET_DISPLAY_SIZE,
  targetSizeForHeight,
  videoPreferencesFor,
  type TargetDisplaySizeLevel,
} from './videoQuality.ts';
import type ChimeLogger from 'amazon-chime-sdk-js/build/logger/Logger.js';
import { ShareCancelled } from './shareAudio.ts';
import { captureScreen, screenShare } from './screenShare.ts';
import { createTileKeeper } from './tileKeeper.ts';
import { startVideoPipeline, type VideoPipeline } from './shaderVideo.ts';
import { samePlan, type VideoPlan } from './videoEffects.ts';
import {
  createTileTracker,
  mediaDeviceError,
  sharerAttendeeId,
  slackUserIdFromExternalId,
  tileHasVideo,
  videoCapabilities,
  type MediaSession,
  type MediaSessionOptions,
} from './mediaSession.ts';

/**
 * Camera, screen share and incoming video for a Chime huddle session.
 * Remote video arrives as "tiles" (one per camera / screen share) that the UI
 * binds <video> elements to. Screen shares are Chime "content share", which
 * joins as a second attendee (`<attendee id>#content`) on the same credentials,
 * as hq-fishbowl does.
 */

export type ChimeVideoControls = Pick<
  MediaSession,
  | 'setAudioOnly'
  | 'setVideoStats'
  | 'setCamera'
  | 'setVideoPlan'
  | 'setScreenShare'
  | 'bindTile'
  | 'unbindTile'
  | 'tileStream'
  | 'setVideoDisplayHeight'
> & {
  stop: () => Promise<void>;
};

const STATS_INTERVAL_MS = 5000;
// Set localStorage['slick-better-huddles:debug'] = '1' to log what the incoming video is doing (resolution, lag, loss).
const DEBUG_STORAGE_KEY = 'slick-better-huddles:debug';

/**
 * Tells Chime which senders to receive and at what resolution, re-choosing
 * whenever the senders or the on-screen tile size change.
 */
export function steerDownlink(audioVideo: AudioVideoFacade, policy: VideoPriorityBasedPolicy) {
  let audioOnly = false;
  let senders: string[] = [];
  let targetSize: TargetDisplaySizeLevel = TARGET_DISPLAY_SIZE.high;

  function choose(): void {
    const preferences = VideoPreferences.prepare();
    for (const spec of videoPreferencesFor(audioOnly ? [] : senders, targetSize))
      preferences.add(new VideoPreference(spec.attendeeId, spec.priority, spec.targetSize));
    policy.chooseRemoteVideoSources(preferences.build());
  }

  audioVideo.addObserver({
    remoteVideoSourcesDidChange: (sources) => {
      senders = sources.map((source) => source.attendee.attendeeId);
      choose();
    },
  });

  // Chime forgets them when it reconnects, and the senders haven't changed.
  const reset = policy.reset.bind(policy);
  policy.reset = () => {
    reset();
    if (senders.length) choose();
  };

  const setVideoDisplayHeight = (cssPixels: number) => {
    const next = targetSizeForHeight(cssPixels * (window.devicePixelRatio || 1));
    if (next === targetSize) return;
    targetSize = next;
    if (senders.length) choose();
  };
  return {
    setVideoDisplayHeight,
    setAudioOnly: (value: boolean) => {
      audioOnly = value;
      choose();
    },
  };
}

function isDebugEnabled(): boolean {
  try {
    return localStorage.getItem(DEBUG_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** With the debug flag on, logs a summary of incoming video every few seconds. Returns a stop function. */
function startStatsLogging(audioVideo: AudioVideoFacade): () => void {
  const timer = setInterval(async () => {
    try {
      const report = await audioVideo.getRTCPeerConnectionStats();
      if (report) console.info('[huddle video]', summarizeVideoStats([...report.values()]));
    } catch (error) {
      console.warn(`Couldn't read huddle video stats: ${(error as Error).message}`);
    }
  }, STATS_INTERVAL_MS);
  return () => clearInterval(timer);
}

function tileOwner(state: VideoTileState, localUserId: string): string | null {
  // Our own screen share comes back as a remote content tile, so content tiles are always mapped by external id.
  if (state.localTile) return localUserId;
  return slackUserIdFromExternalId(state.boundExternalUserId ?? undefined);
}

function tileAttendee(state: VideoTileState, localAttendeeId: string): string | null {
  if (state.localTile) return localAttendeeId || null;
  return state.boundAttendeeId ? sharerAttendeeId(state.boundAttendeeId) : null;
}

/** Mirrors Chime's tile events into the tracker (tiles without a stream, e.g. a stopped camera, are hidden). */
function watchTiles(audioVideo: AudioVideoFacade, options: MediaSessionOptions) {
  const tracker = createTileTracker(options.callbacks.onTilesChanged);
  const keeper = createTileKeeper(tracker, (tileId, element) => audioVideo.bindVideoElement(tileId, element));
  const localAttendeeId = String(options.credentials.attendee.AttendeeId ?? '');
  audioVideo.addObserver({
    videoTileDidUpdate: (state) => {
      if (state.tileId === null) return;
      if (!tileHasVideo(state)) return keeper.remove(state.tileId);
      keeper.update({
        tileId: state.tileId,
        userId: tileOwner(state, options.localUserId),
        attendeeId: tileAttendee(state, localAttendeeId),
        isLocal: state.localTile,
        isContent: state.isContent,
        paused: state.paused,
      });
    },
    videoTileWasRemoved: keeper.remove,
    audioVideoDidStartConnecting: (reconnecting) => {
      if (reconnecting) keeper.restarting();
    },
    audioVideoDidStart: keeper.started,
    remoteVideoSourcesDidChange: (sources) => keeper.senders(sources.map((source) => source.attendee.attendeeId)),
  });
  return { tracker, keeper };
}

/** `cameraConstraints` comes from the browser's uplink plan (videoQuality.ts `uplinkVideoPlan`). */
export function createChimeVideoControls(
  audioVideo: AudioVideoFacade,
  options: MediaSessionOptions,
  downlinkPolicy: VideoPriorityBasedPolicy,
  cameraConstraints: MediaTrackConstraints,
  logger: ChimeLogger,
  limits: Parameters<typeof captureScreen>[0],
): ChimeVideoControls {
  const { tracker, keeper } = watchTiles(audioVideo, options);
  const downlink = steerDownlink(audioVideo, downlinkPolicy);
  let stopStatsLogging: (() => void) | undefined;
  function setVideoStats(value: boolean) {
    stopStatsLogging?.();
    stopStatsLogging = value || isDebugEnabled() ? startStatsLogging(audioVideo) : undefined;
  }
  const capabilities = videoCapabilities(options.credentials.attendee);
  if (!capabilities.canReceive)
    console.warn("Slack's Chime attendee can't receive video (Capabilities.Video), so others' cameras won't show.");
  const camera = new AbortController();
  let cameraOn = false;
  let plan = options.videoPlan;

  let stopped = false;
  // What's being sent right now (null = no video), and the pipeline drawing it.
  let sending: { plan: VideoPlan; pipeline: VideoPipeline } | null = null;
  // One change at a time, so a slow camera can't land after a newer choice.
  let queue: Promise<unknown> = Promise.resolve();

  const share = screenShare(
    audioVideo,
    async (signal) => {
      options.log?.('info', 'Screen share: opening picker');
      const stream = await (options.capture?.(limits, signal) ?? captureScreen(limits, false, false));
      options.log?.(
        'info',
        'Screen share: source selected, audio ' +
          (stream.getAudioTracks().some((track) => track.enabled) ? 'on' : 'off'),
      );
      return stream;
    },
    options.callbacks.onScreenShareEnded,
  );
  const contentObserver: ContentShareObserver = { contentShareDidStop: share.didStop };
  audioVideo.addContentShareObserver(contentObserver);

  async function stopSending(): Promise<void> {
    const pipeline = sending?.pipeline;
    sending = null;
    pipeline?.stop();
    audioVideo.stopLocalVideoTile();
    await audioVideo.stopVideoInput();
  }

  /** Starts, changes or stops Chime's video input to match the camera switch and plan; on failure the old input keeps going. */
  async function applyVideoInput(): Promise<void> {
    if (stopped) return;
    if (!cameraOn) return sending ? stopSending() : undefined;
    if (sending && samePlan(sending.plan, plan)) return;
    if (sending) {
      const updated = await sending.pipeline.update(plan);
      if (stopped) return;
      if (updated) {
        sending.plan = plan;
        return;
      }
    }
    if (!capabilities.canSend) throw new Error("Slack didn't allow this huddle session to send video.");
    const next = await startVideoPipeline(plan, cameraConstraints, camera.signal, logger);
    if (stopped) return next.stop();
    try {
      await audioVideo.startVideoInput(next.stream);
      if (stopped) {
        await audioVideo.stopVideoInput();
        next.stop();
        return;
      }
    } catch (error) {
      next.stop();
      throw mediaDeviceError('camera', error);
    }
    // Chime already stopped the old input's track; this stops the old pipeline's drawing and camera.
    const previous = sending;
    sending = { plan, pipeline: next };
    previous?.pipeline.stop();
    if (!previous) audioVideo.startLocalVideoTile();
  }

  /** Changes one wish, applies it, and puts the wish back if the video couldn't follow. */
  function changeInput(change: () => () => void): Promise<void> {
    const run = async () => {
      const undo = change();
      try {
        await applyVideoInput();
      } catch (error) {
        undo();
        throw error;
      }
    };
    const result = queue.then(run, run);
    queue = result.catch(() => {});
    return result;
  }

  const setCamera = (enabled: boolean) =>
    changeInput(() => {
      const previous = cameraOn;
      cameraOn = enabled;
      return () => (cameraOn = previous);
    });

  const setVideoPlan = (next: VideoPlan) =>
    changeInput(() => {
      const previous = plan;
      plan = next;
      return () => (plan = previous);
    });

  async function setScreenShare(enabled: boolean): Promise<void> {
    try {
      await share.set(enabled);
    } catch (error) {
      if (error instanceof ShareCancelled) throw error;
      throw mediaDeviceError('screen', error);
    }
  }

  return {
    setCamera,
    setVideoPlan,
    setScreenShare,
    bindTile: keeper.bind,
    unbindTile: (id) => {
      const tileId = keeper.unbind(id);
      if (tileId !== null) audioVideo.unbindVideoElement(tileId, false);
    },
    tileStream: (id) => {
      const tileId = keeper.chimeId(id);
      return tileId === null ? null : (audioVideo.getVideoTile(tileId)?.state().boundVideoStream ?? null);
    },
    setVideoDisplayHeight: downlink.setVideoDisplayHeight,
    setAudioOnly(enabled) {
      if (enabled) keeper.dropWaiting();
      downlink.setAudioOnly(enabled);
    },
    setVideoStats,
    async stop() {
      if (stopped) return;
      stopped = true;
      camera.abort();
      stopStatsLogging?.();
      share.close();
      if (sending) await stopSending();
      audioVideo.removeContentShareObserver(contentObserver);
      keeper.stop();
      tracker.clear();
    },
  };
}
