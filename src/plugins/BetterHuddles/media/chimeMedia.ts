import {
  AudioProfile,
  DefaultActiveSpeakerPolicy,
  DefaultBrowserBehavior,
  DefaultDeviceController,
  DefaultEventController,
  DefaultMeetingSession,
  DefaultReconnectController,
  MeetingSessionConfiguration,
  MeetingSessionStatus,
  MeetingSessionStatusCode,
  NoOpEventReporter,
  Versioning,
  VideoPriorityBasedPolicy,
  VoiceFocusDeviceTransformer,
  VideoCodecCapability,
  VideoPriorityBasedPolicyConfig,
  type AudioVideoFacade,
  type AudioVideoObserver,
} from './chimeSdk.ts';
import type AudioVideoController from 'amazon-chime-sdk-js/build/audiovideocontroller/AudioVideoController.js';
import { transcriptionStatusFrom, transcriptResultFrom } from '../captions.ts';
import { createChimeVideoControls } from './chimeVideo.ts';
import { createConnectionWatch, receivedBytes } from './connectionWatch.ts';
import { peerChannel } from './peer.ts';
import { connectedDevice } from './earlyMicrophone.ts';
import { createHandRaiseControls } from './handRaise.ts';
import { createAudioDeviceControls, restoreAudioOutput, retainAudioContext } from './audioDevices.ts';
import { createVoiceFocus } from './voiceFocus.ts';
import { withoutEventIngestion } from './noTelemetry.ts';
import { createRecordingLogger } from './recordingLogger.ts';
import { audioDeviceKind, createSendingWatch } from './sendingWatch.ts';
import { singleRetry, type ReconnectController } from './singleRetry.ts';
import { browserFamily, uplinkVideoPlan, type SendCodec } from './videoQuality.ts';
import {
  createConnectionHealthTracker,
  createParticipantTracker,
  createSpeakingTracker,
  sharerAttendeeId,
  slackUserIdFromExternalId,
  type MediaSession,
  type MediaSessionOptions,
} from './mediaSession.ts';

/**
 * Huddle session on the stock AWS Chime SDK, the same way third-party huddle
 * clients do it: mic in, everyone
 * else's mixed audio out, volume indicators for "who's talking". Camera, screen
 * share and incoming video live in chimeVideo.ts.
 */

const CONNECT_TIMEOUT_MS = 20_000;

const retryNow = singleRetry(DefaultReconnectController.prototype as unknown as ReconnectController);

function describeStatus(status: MeetingSessionStatus): string {
  const code = status.statusCode();
  if (code === MeetingSessionStatusCode.MeetingEnded || code === MeetingSessionStatusCode.TURNCredentialsForbidden)
    return 'The huddle ended.';
  if (code === MeetingSessionStatusCode.AudioAttendeeRemoved) return 'You were removed from the huddle.';
  if (code === MeetingSessionStatusCode.AudioAuthenticationRejected)
    return 'Couldn’t connect to audio. Try joining again.';
  if (code === MeetingSessionStatusCode.AudioJoinedFromAnotherDevice)
    return 'You joined this huddle on another device.';
  if (code === MeetingSessionStatusCode.Left) return 'You left the huddle.';
  return `The huddle connection dropped (Chime status ${MeetingSessionStatusCode[code] ?? code}).`;
}

/**
 * Maps Chime attendees to Slack users as they come and go, feeding their
 * volume into the speaking tracker. Our own attendee id is known up front, so
 * your indicator works even if Slack's ExternalUserId format can't be parsed.
 * Returns a function that stops watching.
 */
function watchSpeakers(
  audioVideo: AudioVideoFacade,
  options: MediaSessionOptions,
  localAttendeeId: string,
  removeAttendee: (attendeeId: string) => void,
): () => void {
  const tracker = createSpeakingTracker(options.callbacks.onSpeaking, options.callbacks.onMutedChanged);
  const participants = createParticipantTracker(options.callbacks.onParticipantsChanged);
  const userByAttendee = new Map<string, string>();
  let activeSpeaker: string | null = null;
  const reportActiveSpeaker = (attendeeId: string | null) => {
    if (attendeeId === activeSpeaker) return;
    activeSpeaker = attendeeId;
    options.callbacks.onActiveSpeaker(attendeeId);
  };
  // Chime ranks everyone it has heard lately; only the top one is shown.
  const onActiveSpeakers = (attendeeIds: string[]) =>
    reportActiveSpeaker(
      attendeeIds.find((attendeeId) => sharerAttendeeId(attendeeId) === attendeeId && userByAttendee.has(attendeeId)) ??
        null,
    );
  audioVideo.subscribeToActiveSpeakerDetector(new DefaultActiveSpeakerPolicy(), onActiveSpeakers);
  audioVideo.realtimeSubscribeToAttendeeIdPresence((attendeeId, present, externalUserId, dropped) => {
    const userId = attendeeId === localAttendeeId ? options.localUserId : slackUserIdFromExternalId(externalUserId);
    if (!userId) return;
    participants.update(attendeeId, userId, present, dropped && attendeeId !== localAttendeeId);
    if (!present) {
      removeAttendee(attendeeId);
      audioVideo.realtimeUnsubscribeFromVolumeIndicator(attendeeId);
      userByAttendee.delete(attendeeId);
      tracker.remove(attendeeId);
      if (attendeeId === activeSpeaker) reportActiveSpeaker(null);
      return;
    }
    if (userByAttendee.has(attendeeId)) return;
    userByAttendee.set(attendeeId, userId);
    audioVideo.realtimeSubscribeToVolumeIndicator(attendeeId, (_id, volume, muted) =>
      tracker.update(attendeeId, volume, muted),
    );
  });
  return () => {
    participants.stop();
    audioVideo.unsubscribeFromActiveSpeakerDetector(onActiveSpeakers);
  };
}

/** Resolves when Chime reports audio started; rejects if it stops first or takes too long. */
function waitForStart(
  audioVideo: AudioVideoFacade,
  onEndedAfterStart: (status: MeetingSessionStatus) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let started = false;
    const timer = setTimeout(
      () =>
        reject(
          new Error(`Audio connection timed out after ${CONNECT_TIMEOUT_MS / 1000}s. Check your network or firewall.`),
        ),
      CONNECT_TIMEOUT_MS,
    );
    const observer: AudioVideoObserver = {
      audioVideoDidStart: () => {
        started = true;
        clearTimeout(timer);
        resolve();
      },
      audioVideoDidStop: (status) => {
        clearTimeout(timer);
        if (started) onEndedAfterStart(status);
        else reject(new Error(describeStatus(status)));
      },
    };
    audioVideo.addObserver(observer);
  });
}

function toCodecCapability(codec: SendCodec): VideoCodecCapability {
  return codec === 'vp8' ? VideoCodecCapability.vp8() : VideoCodecCapability.h264ConstrainedBaselineProfile();
}

export async function createChimeMediaSession(options: MediaSessionOptions): Promise<MediaSession> {
  const { signal } = options;
  signal?.throwIfAborted();
  const logger = createRecordingLogger(options.log ?? (() => {}));
  const configuration = new MeetingSessionConfiguration(
    { Meeting: withoutEventIngestion(options.credentials.meeting) },
    { Attendee: options.credentials.attendee },
  );
  // No meeting-event reports to Amazon (see noTelemetry.ts): no ingestion URL, and a reporter that drops everything.
  configuration.urls!.eventIngestionURL = null;
  const eventController = new DefaultEventController(configuration, logger, new NoOpEventReporter());
  // Not Chime's default (AllHighest), which never backs off and lets video lag grow on a busy connection; see videoQuality.ts.
  const downlinkPolicy = new VideoPriorityBasedPolicy(logger, VideoPriorityBasedPolicyConfig.Default);
  configuration.videoDownlinkBandwidthPolicy = downlinkPolicy;
  // Slack's server pauses videos your connection can't keep up with; by default they'd go black.
  configuration.keepLastFrameWhenPaused = true;
  const browser = new DefaultBrowserBehavior();
  const uplink = uplinkVideoPlan(browserFamily(browser.hasChromiumWebRTC(), browser.name()));
  configuration.enableSimulcastForUnifiedPlanChromiumBasedBrowsers = uplink.simulcast;
  // Web Audio carries the mic through Voice Focus, and keeps mute on its output across mic swaps.
  const session = new DefaultMeetingSession(
    configuration,
    logger,
    new DefaultDeviceController(logger, { enableWebAudio: true }),
    eventController,
  );
  const audioVideo = session.audioVideo;
  const localAttendeeId = configuration.credentials?.attendeeId ?? '';
  const speakerOutput = new Audio();
  speakerOutput.autoplay = true;
  audioVideo.setAudioProfile(AudioProfile.fullbandSpeechMono(true));
  audioVideo.setContentAudioProfile(new AudioProfile(null, true));
  // Before start(), so tiles for people already sharing video aren't missed.
  if (uplink.codecs) {
    const codecs = uplink.codecs.map(toCodecCapability);
    audioVideo.setVideoCodecSendPreferences?.(codecs);
    audioVideo.setContentShareVideoCodecPreferences?.(codecs);
  }
  const video = createChimeVideoControls(
    audioVideo,
    options,
    downlinkPolicy,
    uplink.capture,
    logger,
    configuration.meetingFeatures.contentMaxResolution,
  );

  const peers = peerChannel(audioVideo, localAttendeeId, (event) => options.callbacks.onPeerEvent?.(event));
  const hands = createHandRaiseControls(audioVideo, {
    roomId: options.roomId,
    localUserId: options.localUserId,
    localAttendeeId,
    onStickersChanged: options.callbacks.onStickersChanged,
  });
  const health = createConnectionHealthTracker(options.callbacks.onConnectionHealth);
  const onLocalSignal = (strength: number) => health.setLocalSignal(strength);
  const onFatalError = (error: Error) => logger.error(`Chime realtime fatal error: ${error.message}`);
  const connection = createConnectionWatch((interrupted) => {
    if (interrupted) logger.warn('Huddle connection interrupted.');
    options.callbacks.onReconnecting(interrupted);
  }, reconnect);
  const onOnline = () => {
    connection.online();
    retryNow();
  };
  function reconnect() {
    logger.warn('The network is back but the huddle is silent, reconnecting…');
    const { audioVideoController } = session as unknown as { audioVideoController: AudioVideoController };
    const status = new MeetingSessionStatus(MeetingSessionStatusCode.ConnectionHealthReconnect);
    audioVideoController.handleMeetingSessionStatus(status, null);
    retryNow();
  }
  const sending = createSendingWatch((stalled) => {
    if (stalled) void logAudioState('No audio is being sent');
    else logger.info('Audio is being sent again');
    options.callbacks.onAudioStalled(stalled);
  });
  async function logAudioState(reason: string) {
    const context = DefaultDeviceController.getAudioContext();
    const before = context.currentTime;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const kind = (wanted: MediaDeviceKind) =>
      audioDeviceKind(devices.find((device) => device.kind === wanted)?.label ?? '');
    const clock = context.currentTime > before ? 'moving' : 'stuck';
    logger.warn(
      `${reason}: audio engine ${context.state}, clock ${clock}, default microphone ${kind('audioinput')}, default speaker ${kind('audiooutput')}`,
    );
  }
  const connectionObserver: AudioVideoObserver = {
    audioVideoDidStartConnecting: (reconnecting) => {
      if (!reconnecting) return;
      logger.warn('Huddle is reconnecting…');
      connection.restarting();
    },
    audioVideoDidStart: () => {
      health.setNetwork('good');
      connection.started();
    },
    connectionDidBecomeGood: () => health.setNetwork('good'),
    connectionDidBecomePoor: () => {
      logger.warn('Huddle connection became poor.');
      health.setNetwork('poor');
    },
    connectionDidSuggestStopVideo: () => {
      logger.warn('Huddle connection is severely degraded (Chime suggested stopping video).');
      health.setNetwork('bad');
    },
    metricsDidReceive: (report) => {
      const bytes = receivedBytes(report.getRTCStatsReport().values());
      if (bytes !== undefined) connection.received(bytes);
      const metrics = report.getObservableMetrics();
      sending.sent(metrics.audioPacketsSent, connection.interrupted());
      const raw = Number.isFinite(metrics.currentRoundTripTimeMs)
        ? metrics.currentRoundTripTimeMs
        : metrics.audioUpstreamRoundTripTimeMs;
      if (!Number.isFinite(raw) || raw < 0) return;
      const ms = Math.round(raw);
      health.setPing(ms);
      options.callbacks.onPing(ms);
    },
  };
  let stopSpeakers: (() => void) | null = null;
  let stopped = false;
  let startMuted = options.startMuted;
  const audio = createAudioDeviceControls(audioVideo, speakerOutput, () => stopped || !!signal?.aborted, {
    autoGain: options.autoGain,
    capture: options.microphone,
    noiseSuppression: options.noiseSuppression,
    voiceFocus: createVoiceFocus({
      Transformer: VoiceFocusDeviceTransformer,
      sdkVersion: Versioning.sdkVersion,
      logger,
    }),
    onProcessing: options.callbacks.onAudioProcessing,
    deviceChanges: navigator.mediaDevices,
    onMicUnavailable: (hint) => {
      startMuted = true;
      options.callbacks.onMicUnavailable(hint);
    },
    onMicSelected: options.callbacks.onMicSelected,
    log: options.log,
  });
  const onTranscriptEvent = (event: unknown) => {
    const status = transcriptionStatusFrom(event);
    if (status) {
      logger.info(`transcription ${status.state}${status.languageCode ? ` (${status.languageCode})` : ''}`);
      options.callbacks.onTranscriptionStatus(status);
      return;
    }
    const result = transcriptResultFrom(event, ({ attendeeId, externalUserId }) =>
      attendeeId === localAttendeeId ? options.localUserId : slackUserIdFromExternalId(externalUserId),
    );
    if (result) options.callbacks.onTranscript(result);
  };
  const releaseContext = retainAudioContext(() => DefaultDeviceController.closeAudioContext());
  let started = false;
  let onHungUp = () => {};
  const hungUp = new Promise<void>((resolve) => (onHungUp = resolve));
  // Chime's own timers and loggers outlive stop(); destroying it before it has hung up would cut that short.
  const destroySession = async () => {
    if (started) await hungUp;
    await session.destroy();
  };
  let stopping: Promise<void> | null = null;
  const stop = () => (stopping ??= teardown());
  async function teardown(): Promise<void> {
    stopped = true;
    try {
      hands.stop();
      try {
        peers.stop();
      } catch {
        logger.warn('Peer channel already closed');
      }
      stopSpeakers?.();
      stopSpeakers = null;
      audioVideo.removeObserver(connectionObserver);
      window.removeEventListener('offline', connection.offline);
      window.removeEventListener('online', onOnline);
      connection.stop();
      audioVideo.realtimeUnsubscribeToLocalSignalStrengthChange(onLocalSignal);
      audioVideo.realtimeUnsubscribeToFatalError(onFatalError);
      audioVideo.transcriptionController?.unsubscribeFromTranscriptEvent(onTranscriptEvent);
      // Video teardown failing (e.g. a camera that already vanished) mustn't leave the call's audio running.
      await video.stop().catch((error: Error) => console.warn(`Stopping huddle video failed: ${error.message}`));
      audioVideo.stop();
      await audioVideo.stopAudioInput();
      await audio.stop();
    } finally {
      releaseContext();
      audioVideo.unbindAudioElement();
      void destroySession().catch((error: Error) =>
        console.warn(`[slick] [Better Huddles] Cleaning up the call failed: ${error.message}`),
      );
    }
  }

  async function connect() {
    // The server takes a while to answer, so dial it while the microphone opens.
    audioVideo.start({ signalingOnly: true });
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    signal?.throwIfAborted();
    await audio.startMicrophone(connectedDevice(devices, 'audioinput', options.audioInputId));
    signal?.throwIfAborted();
    await audioVideo.bindAudioElement(speakerOutput);
    await restoreAudioOutput(
      audio.setAudioOutput,
      connectedDevice(devices, 'audiooutput', options.audioOutputId),
      (message) => logger.warn(message),
    );
    signal?.throwIfAborted();
    stopSpeakers = watchSpeakers(audioVideo, options, localAttendeeId, hands.removeAttendee);
    audioVideo.addObserver(connectionObserver);
    window.addEventListener('offline', connection.offline);
    window.addEventListener('online', onOnline);
    audioVideo.realtimeSubscribeToLocalSignalStrengthChange(onLocalSignal);
    audioVideo.realtimeSubscribeToFatalError(onFatalError);
    audioVideo.transcriptionController?.subscribeToTranscriptEvent(onTranscriptEvent);
    const connected = waitForStart(audioVideo, (status) => {
      if (stopped) return;
      const code = status.statusCode();
      options.callbacks.onEnded(
        describeStatus(status),
        code === MeetingSessionStatusCode.MeetingEnded,
        code === MeetingSessionStatusCode.AudioAttendeeRemoved ||
          code === MeetingSessionStatusCode.AudioJoinedFromAnotherDevice,
      );
      void stop();
    });
    // Muted before start() so not even the first packets of mic audio reach Chime.
    if (startMuted) audioVideo.realtimeMuteLocalAudio();
    audioVideo.addObserver({ audioVideoDidStop: () => onHungUp() });
    started = true;
    audioVideo.start();
    await connected;
    signal?.throwIfAborted();
    hands.start();
    if (startMuted) audioVideo.realtimeMuteLocalAudio();
    else audioVideo.realtimeUnmuteLocalAudio();
  }

  try {
    // A microphone prompt can stay open long after you leave, so don't wait for it.
    const left = new Promise<never>((_, reject) =>
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
    await Promise.race([connect(), left]);
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    setAudioInput: audio.setAudioInput,
    setAudioOutput: audio.setAudioOutput,
    setAutoGain: audio.setAutoGain,
    setNoiseSuppression: audio.setNoiseSuppression,
    watchInputLevel: audio.watchInputLevel,
    sendPeer: peers.send,
    setSticker: hands.setSticker,
    setMuted: (muted) => (muted ? audioVideo.realtimeMuteLocalAudio() : audioVideo.realtimeUnmuteLocalAudio()),
    setAudioOnly: video.setAudioOnly,
    setVideoStats: video.setVideoStats,
    setCamera: video.setCamera,
    setVideoPlan: video.setVideoPlan,
    setScreenShare: video.setScreenShare,
    bindTile: video.bindTile,
    unbindTile: video.unbindTile,
    tileStream: video.tileStream,
    setVideoDisplayHeight: video.setVideoDisplayHeight,
    stop,
  };
}
