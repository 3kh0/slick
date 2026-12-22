import {
  AudioProfile,
  DefaultActiveSpeakerPolicy,
  DefaultBrowserBehavior,
  DefaultDeviceController,
  DefaultEventController,
  DefaultMeetingSession,
  MeetingSessionConfiguration,
  MeetingSessionStatusCode,
  NoOpEventReporter,
  VideoPriorityBasedPolicy,
  VideoCodecCapability,
  VideoPriorityBasedPolicyConfig,
  VoiceFocusDeviceTransformer,
  type AudioVideoFacade,
  type AudioVideoObserver,
  type Logger,
  type MeetingSessionStatus,
  type VoiceFocusTransformDevice,
} from './chimeSdk.ts';
import { transcriptResultFrom } from '../captions.ts';
import { createChimeVideoControls } from './chimeVideo.ts';
import { createHandRaiseControls } from './handRaise.ts';
import { createAudioDeviceControls, restoreAudioOutput, type NoiseSuppressor } from './audioDevices.ts';
import { withoutEventIngestion } from './noTelemetry.ts';
import { createRecordingLogger } from './recordingLogger.ts';
import { browserFamily, uplinkVideoPlan, type SendCodec } from './videoQuality.ts';
import {
  createConnectionHealthTracker,
  createParticipantTracker,
  createSpeakingTracker,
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

function describeStatus(status: MeetingSessionStatus): string {
  const code = status.statusCode();
  if (code === MeetingSessionStatusCode.MeetingEnded || code === MeetingSessionStatusCode.TURNCredentialsForbidden)
    return 'The huddle ended.';
  if (code === MeetingSessionStatusCode.AudioAttendeeRemoved) return 'You were removed from the huddle.';
  if (code === MeetingSessionStatusCode.AudioAuthenticationRejected)
    return "The huddle's audio server rejected Slack's credentials. Try joining again.";
  if (code === MeetingSessionStatusCode.AudioJoinedFromAnotherDevice)
    return 'You joined this huddle from another device.';
  if (code === MeetingSessionStatusCode.Left) return 'You left the huddle.';
  return `The huddle connection dropped (Chime status ${MeetingSessionStatusCode[code] ?? code}).`;
}

/**
 * Maps Chime attendees to Slack users as they come and go, feeding their
 * volume into the speaking tracker. Our own attendee id is known up front, so
 * your indicator works even if Slack's ExternalUserId format can't be parsed.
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
  let lastActiveSpeaker: string | null = null;
  const onActiveSpeakers = (attendeeIds: string[]) => {
    let next: string | null = null;
    for (const attendeeId of attendeeIds) {
      if (attendeeId.endsWith('#content')) continue;
      const userId = attendeeId === localAttendeeId ? options.localUserId : (userByAttendee.get(attendeeId) ?? null);
      if (userId) {
        next = userId;
        break;
      }
    }
    if (next !== lastActiveSpeaker) {
      lastActiveSpeaker = next;
      options.callbacks.onActiveSpeaker(next);
    }
  };
  audioVideo.subscribeToActiveSpeakerDetector(new DefaultActiveSpeakerPolicy(), onActiveSpeakers);
  audioVideo.realtimeSubscribeToAttendeeIdPresence((attendeeId, present, externalUserId) => {
    const userId = attendeeId === localAttendeeId ? options.localUserId : slackUserIdFromExternalId(externalUserId);
    if (!userId) return;
    participants.update(attendeeId, userId, present);
    if (!present) {
      removeAttendee(attendeeId);
      audioVideo.realtimeUnsubscribeFromVolumeIndicator(attendeeId);
      userByAttendee.delete(attendeeId);
      tracker.remove(userId);
      if (lastActiveSpeaker === userId) {
        lastActiveSpeaker = null;
        options.callbacks.onActiveSpeaker(null);
      }
      return;
    }
    if (userByAttendee.has(attendeeId)) return;
    userByAttendee.set(attendeeId, userId);
    audioVideo.realtimeSubscribeToVolumeIndicator(attendeeId, (_id, volume, muted) =>
      tracker.update(userId, volume, muted),
    );
  });
  return () => audioVideo.unsubscribeFromActiveSpeakerDetector(onActiveSpeakers);
}

/** Resolves when Chime reports audio started; rejects if it stops first or takes too long. */
function waitForStart(audioVideo: AudioVideoFacade, onEndedAfterStart: (reason: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let started = false;
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            `Couldn't reach the huddle's audio server within ${CONNECT_TIMEOUT_MS / 1000}s. Check your network or firewall.`,
          ),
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
        if (started) onEndedAfterStart(describeStatus(status));
        else reject(new Error(describeStatus(status)));
      },
    };
    audioVideo.addObserver(observer);
  });
}

function toCodecCapability(codec: SendCodec): VideoCodecCapability {
  return codec === 'vp8' ? VideoCodecCapability.vp8() : VideoCodecCapability.h264ConstrainedBaselineProfile();
}

function createVoiceFocusSuppressor(logger: Logger, isStopped: () => boolean): NoiseSuppressor {
  let transformerPromise: Promise<VoiceFocusDeviceTransformer | null> | null = null;
  let transformDevice: VoiceFocusTransformDevice | null = null;
  let stopped = false;

  async function ensureTransformer(): Promise<VoiceFocusDeviceTransformer | null> {
    if (stopped || isStopped()) return null;
    if (!transformerPromise) {
      transformerPromise = (async () => {
        try {
          if (!(await VoiceFocusDeviceTransformer.isSupported(undefined, { logger }))) {
            logger.info('Amazon Voice Focus is not supported in this browser; using browser noise suppression.');
            return null;
          }
          const transformer = await VoiceFocusDeviceTransformer.create({}, { logger });
          if (stopped || isStopped()) {
            await VoiceFocusDeviceTransformer.destroyVoiceFocus(transformer).catch(() => {});
            return null;
          }
          if (!transformer.isSupported()) {
            logger.info('Amazon Voice Focus is unsupported on this device; using browser noise suppression.');
            await VoiceFocusDeviceTransformer.destroyVoiceFocus(transformer).catch(() => {});
            return null;
          }
          logger.info('Amazon Voice Focus noise suppression ready.');
          return transformer;
        } catch (error) {
          logger.warn(`Amazon Voice Focus unavailable, falling back to browser noise suppression: ${String(error)}`);
          return null;
        }
      })();
    }
    return transformerPromise;
  }

  return {
    async prepare() {
      return Boolean(await ensureTransformer());
    },
    async wrap(stream) {
      const transformer = await ensureTransformer();
      if (!transformer || stopped || isStopped()) return undefined;
      transformDevice = transformDevice
        ? await transformDevice.chooseNewInnerDevice(stream)
        : ((await transformer.createTransformDevice(stream, {
            agc: { useVoiceFocusAGC: false, useBuiltInAGC: true },
          })) ?? null);
      if (stopped || isStopped()) {
        await transformDevice?.stop().catch(() => {});
        transformDevice = null;
        return undefined;
      }
      return transformDevice ?? undefined;
    },
    async stop() {
      stopped = true;
      const device = transformDevice;
      transformDevice = null;
      await device?.stop().catch(() => {});
      const pending = transformerPromise;
      transformerPromise = null;
      const transformer = await pending?.catch(() => null);
      if (transformer) await VoiceFocusDeviceTransformer.destroyVoiceFocus(transformer).catch(() => {});
    },
  };
}

export async function createChimeMediaSession(options: MediaSessionOptions): Promise<MediaSession> {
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
  const browser = new DefaultBrowserBehavior();
  const uplink = uplinkVideoPlan(browserFamily(browser.hasChromiumWebRTC(), browser.name()));
  configuration.enableSimulcastForUnifiedPlanChromiumBasedBrowsers = uplink.simulcast;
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
  // Before start(), so tiles for people already sharing video aren't missed.
  audioVideo.setAudioProfile(AudioProfile.fullbandSpeechMono(true));
  audioVideo.setContentAudioProfile(new AudioProfile(null, true));
  if (uplink.codecs) {
    const codecs = uplink.codecs.map(toCodecCapability);
    audioVideo.setVideoCodecSendPreferences?.(codecs);
    audioVideo.setContentShareVideoCodecPreferences?.(codecs);
  }
  const video = createChimeVideoControls(audioVideo, options, downlinkPolicy, {
    ...uplink.capture,
    ...(options.cameraInputId ? { deviceId: { exact: options.cameraInputId } } : {}),
  });

  const hands = createHandRaiseControls(audioVideo, {
    roomId: options.roomId,
    localUserId: options.localUserId,
    onRaisedHandsChanged: options.callbacks.onRaisedHandsChanged,
  });
  const health = createConnectionHealthTracker(options.callbacks.onConnectionHealth);
  const onLocalSignal = (signalStrength: number) => health.setLocalSignal(signalStrength);
  const onFatalError = (error: Error) => logger.error(`Chime realtime fatal error: ${error.message}`);
  const healthObserver: AudioVideoObserver = {
    audioVideoDidStartConnecting: (reconnecting) => {
      if (reconnecting) {
        logger.warn('Huddle connection interrupted, reconnecting…');
        health.setReconnecting(true);
      }
    },
    audioVideoDidStart: () => health.setReconnecting(false),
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
      const metrics = report.getObservableMetrics();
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
  // Ends the "a microphone was plugged in" watch, once any microphone works (or the session stops).
  let stopMicWatch: () => void = () => {};
  const audio = createAudioDeviceControls(audioVideo, speakerOutput, () => stopped, {
    noiseSuppression: options.noiseSuppression ?? true,
    suppressor: createVoiceFocusSuppressor(logger, () => stopped),
  });
  const onTranscriptEvent = (event: unknown) => {
    if (event && typeof event === 'object' && 'type' in event) {
      logger.info(`transcription ${String(event.type)}`);
      return;
    }
    const result = transcriptResultFrom(event, ({ attendeeId, externalUserId }) =>
      attendeeId === localAttendeeId ? options.localUserId : slackUserIdFromExternalId(externalUserId),
    );
    if (result) options.callbacks.onTranscript(result);
  };
  async function stop(): Promise<void> {
    if (stopped) return;
    stopped = true;
    hands.stop();
    stopMicWatch();
    stopSpeakers?.();
    stopSpeakers = null;
    audioVideo.removeObserver(healthObserver);
    audioVideo.realtimeUnsubscribeToLocalSignalStrengthChange(onLocalSignal);
    audioVideo.realtimeUnsubscribeToFatalError(onFatalError);
    audioVideo.transcriptionController?.unsubscribeFromTranscriptEvent(onTranscriptEvent);
    // Video teardown failing (e.g. a camera that already vanished) mustn't leave the call's audio running.
    await video.stop().catch((error: Error) => console.warn(`Stopping huddle video failed: ${error.message}`));
    audioVideo.stop();
    await audioVideo.stopAudioInput();
    await audio.stop();
    audioVideo.unbindAudioElement();
  }

  // Picks up a microphone plugged in mid-call. `devicechange` also fires for cameras and
  // speakers, so every retry may still find no microphone. Starts it muted: a mic appearing
  // never broadcasts on its own, you press the mic button to talk.
  function watchForMicrophone(): void {
    const retry = async () => {
      if (stopped) return;
      try {
        audioVideo.realtimeMuteLocalAudio();
        await audio.setAudioInput('default');
        stopMicWatch();
        options.callbacks.onMicRecovered();
      } catch {
        // Still no microphone to use; keep waiting for the next device change.
      }
    };
    navigator.mediaDevices.addEventListener('devicechange', retry);
    stopMicWatch = () => navigator.mediaDevices.removeEventListener('devicechange', retry);
  }

  let micMissing = false;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const available = (kind: MediaDeviceKind, id?: string) =>
      devices.some((device) => device.kind === kind && device.deviceId === id) ? id! : 'default';
    try {
      await audio.setAudioInput(available('audioinput', options.audioInputId));
    } catch (error) {
      // No microphone (or none usable) shouldn't keep you out of the huddle: join listening-only.
      micMissing = true;
      const hint = (error as Error).message;
      logger.warn(`the microphone couldn't be started (${hint}); joining without it`);
      options.callbacks.onMicUnavailable(hint);
    }
    await audioVideo.bindAudioElement(speakerOutput);
    await restoreAudioOutput(audio.setAudioOutput, available('audiooutput', options.audioOutputId), (message) =>
      logger.warn(message),
    );
    stopSpeakers = watchSpeakers(audioVideo, options, localAttendeeId, hands.removeAttendee);
    audioVideo.addObserver(healthObserver);
    audioVideo.realtimeSubscribeToLocalSignalStrengthChange(onLocalSignal);
    audioVideo.realtimeSubscribeToFatalError(onFatalError);
    audioVideo.transcriptionController?.subscribeToTranscriptEvent(onTranscriptEvent);
    const started = waitForStart(audioVideo, (reason) => {
      void stop();
      options.callbacks.onEnded(reason);
    });
    // Muted before start() so not even the first packets of mic audio reach Chime.
    if (options.startMuted || micMissing) audioVideo.realtimeMuteLocalAudio();
    audioVideo.start();
    await started;
    hands.start();
    if (options.startMuted || micMissing) audioVideo.realtimeMuteLocalAudio();
    else audioVideo.realtimeUnmuteLocalAudio();
    if (micMissing) watchForMicrophone();
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    setAudioInput: async (deviceId: string) => {
      await audio.setAudioInput(deviceId);
      // A microphone chosen in Huddle settings replaces the plug-in watch.
      stopMicWatch();
    },
    setAudioOutput: audio.setAudioOutput,
    setNoiseSuppression: audio.setNoiseSuppression,
    setHandRaised: hands.setHandRaised,
    setMuted: (muted) => (muted ? audioVideo.realtimeMuteLocalAudio() : audioVideo.realtimeUnmuteLocalAudio()),
    setCamera: video.setCamera,
    setShader: video.setShader,
    setScreenShare: video.setScreenShare,
    bindTile: video.bindTile,
    unbindTile: video.unbindTile,
    setVideoDisplayHeight: video.setVideoDisplayHeight,
    stop,
  };
}
