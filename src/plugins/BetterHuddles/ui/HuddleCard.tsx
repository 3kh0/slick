// The mini huddle card (picture in picture and the bottom of Slack's sidebar):
// who's talking, how long you've been in, mute and open, and on click the
// video of whoever is talking.

import type { VideoTile } from '../media/mediaSession.ts';
import {
  avatarHue,
  callAttendees,
  avatarInitials,
  formatElapsed,
  memberDisplayName,
  memberPhotoUrl,
  talkingTitle,
} from './callText.ts';
import { useCallState, useHuddleUi, useMirrorOwnVideo } from './context.ts';
import { featuredVideoTile, nextFeaturedSpeaker, orderSpeakers } from './featured.ts';
import { Icon } from './icons.tsx';

const STREAM_CHECK_MS = 1_000;

function useNow(intervalMs: number, active: boolean): number {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, active]);
  return now;
}

/** Who's talking (ordered) and who the card features: the current speaker, or the last one. */
export function useFeaturedSpeaker() {
  const state = useCallState();
  const speakers = orderSpeakers(state.speaking, state.participants, state.localUserId);
  const previous = React.useRef<string | null>(null);
  const featured = nextFeaturedSpeaker(previous.current, speakers, state.participants, state.localUserId);
  previous.current = featured;
  return { speakers, featured };
}

function SpeakerName({ userId, you }: { userId: string; you: boolean }) {
  const { useMember } = useHuddleUi();
  const member = useMember(userId);
  return you ? 'You' : memberDisplayName(member);
}

/** Names only resolve through a hook per person, so the title is assembled from the first two. */
function TalkingTitle({ speakers, count }: { speakers: string[]; count: number }) {
  const state = useCallState();
  const { useMember } = useHuddleUi();
  const first = useMember(speakers[0] ?? '');
  const second = useMember(speakers[1] ?? '');
  const name = (userId: string | undefined, member: typeof first) =>
    userId === state.localUserId ? 'You' : memberDisplayName(member);
  const names = speakers.map((userId, index) =>
    index === 0 ? name(userId, first) : index === 1 ? name(userId, second) : userId,
  );
  const title = talkingTitle(names, count);
  return <strong title={title}>{title}</strong>;
}

interface AvatarProps {
  userId: string | null;
  size: number;
  speaking: boolean;
}

export function Avatar({ userId, size, speaking }: AvatarProps) {
  const { useMember } = useHuddleUi();
  const member = useMember(userId ?? '');
  const name = memberDisplayName(member);
  const photo = memberPhotoUrl(member);
  const [failed, setFailed] = React.useState('');
  return (
    <span
      className={speaking ? 'sbh-avatar sbh-avatar--speaking' : 'sbh-avatar'}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {photo && failed !== photo ? (
        <img src={photo} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(photo)} />
      ) : (
        <span className="sbh-avatar-initials" style={{ background: `hsl(${avatarHue(userId ?? name)} 45% 38%)` }}>
          {avatarInitials(name)}
        </span>
      )}
    </span>
  );
}

/**
 * A tile's video through its MediaStream rather than Chime's binding, so the
 * popped-out stage and the main window's card can show the same tile.
 */
function StreamVideo({ tile, mirrored }: { tile: VideoTile; mirrored: boolean }) {
  const { call } = useHuddleUi();
  const videoRef = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    // Chime can swap a tile's stream (resubscribing, a new camera), so keep checking.
    const attach = () => {
      const stream = call.tileStream(tile.tileId);
      if (element.srcObject !== stream) element.srcObject = stream;
    };
    attach();
    const timer = setInterval(attach, STREAM_CHECK_MS);
    return () => {
      clearInterval(timer);
      element.srcObject = null;
    };
  }, [call, tile.tileId]);
  return (
    <video
      ref={videoRef}
      className={mirrored ? 'sbh-video sbh-video--mirrored' : 'sbh-video'}
      autoPlay
      playsInline
      muted
    />
  );
}

/** Reports how tall the video is on screen, so Chime downloads only that much. */
function useReportedHeight(ref: React.RefObject<HTMLElement | null>, source: string) {
  const { call } = useHuddleUi();
  React.useLayoutEffect(() => {
    const element = ref.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return;
    const observer = new view.ResizeObserver(([entry]) => call.setVideoDisplayHeight(entry.contentRect.height, source));
    observer.observe(element);
    return () => {
      observer.disconnect();
      call.setVideoDisplayHeight(0, source);
    };
  }, [call, ref, source]);
}

/** Who's talking, big: a screen share, their camera, any camera, or their photo. */
export function SpeakerView({ source, avatarSize = 96 }: { source: string; avatarSize?: number }) {
  const state = useCallState();
  const { featured, speakers } = useFeaturedSpeaker();
  const ref = React.useRef<HTMLDivElement>(null);
  const tile = featuredVideoTile(state.tiles, featured, state.localUserId);
  useReportedHeight(ref, source);
  const subject = tile?.userId ?? featured;
  const own = tile?.isLocal && !tile.isContent;
  const mirrorOwn = useMirrorOwnVideo();
  return (
    <div className="sbh-speaker" ref={ref}>
      {tile ? (
        <StreamVideo tile={tile} mirrored={Boolean(own && mirrorOwn)} />
      ) : (
        <Avatar userId={featured} size={avatarSize} speaking={Boolean(featured && speakers.includes(featured))} />
      )}
      {subject && (
        <span className="sbh-speaker-name">
          {tile?.isContent && <Icon name="monitor-up" size={14} />}
          <SpeakerName userId={subject} you={subject === state.localUserId} />
        </span>
      )}
    </div>
  );
}

interface HuddleCardProps {
  expanded: boolean;
  onToggle: () => void;
  /** Picture in picture drags its window by the card; true when the press became a drag, not a click. */
  wasDragged?: () => boolean;
}

/** The open button: the full call in Slack, the call's own window, or (in picture in picture) back to Slack. */
function useOpenAction() {
  const { surface, useCallSurface, moveCall, openCall } = useHuddleUi();
  const callSurface = useCallSurface();
  if (surface === 'pip')
    return { label: 'Return to Slack', title: 'Return to Slack', onClick: () => moveCall('slack') };
  if (callSurface === 'slack') return { label: 'Open huddle', title: 'Open huddle (Control-H)', onClick: openCall };
  const label = callSurface === 'pip' ? 'Show picture in picture' : 'Show huddle window';
  return { label, title: `${label} (Control-H)`, onClick: openCall };
}

export function HuddleCard({ expanded, onToggle, wasDragged }: HuddleCardProps) {
  const { call, conversationLabel } = useHuddleUi();
  const open = useOpenAction();
  const state = useCallState();
  const connected = state.status === 'connected';
  const now = useNow(1000, connected);
  const { speakers, featured } = useFeaturedSpeaker();
  const where = conversationLabel(state.channelId);
  const subtitle = connected ? `${where} · ${formatElapsed((now - state.connectedAt) / 1000)}` : where;
  const toggle = () => {
    if (wasDragged?.()) return;
    onToggle();
  };
  return (
    <div
      className={expanded ? 'sbh-card sbh-card--expanded' : 'sbh-card'}
      onClick={(event) => {
        if (!(event.target as Element).closest('.sbh-card-action')) toggle();
      }}
    >
      <button
        type="button"
        className="sbh-card-main"
        aria-expanded={expanded}
        aria-label={`${expanded ? 'Hide' : 'Show'} video, huddle in ${where}`}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
      >
        {!expanded && (
          <Avatar userId={featured} size={32} speaking={Boolean(featured && speakers.includes(featured))} />
        )}
        <span className="sbh-card-text">
          {connected ? (
            <TalkingTitle speakers={speakers} count={callAttendees(state).length} />
          ) : (
            <strong>Connecting…</strong>
          )}
          <span>{subtitle}</span>
        </span>
      </button>
      <button
        type="button"
        className={`sbh-card-action${state.muted ? ' sbh-card-action--off' : ''}`}
        aria-label={state.muted ? 'Unmute microphone' : 'Mute microphone'}
        title={state.muted ? 'Unmute microphone' : 'Mute microphone'}
        aria-pressed={state.muted}
        disabled={!connected}
        onClick={call.toggleMute}
      >
        <Icon name={state.muted ? 'mic-off' : 'mic'} size={18} />
      </button>
      <button
        type="button"
        className="sbh-card-action"
        aria-label={open.label}
        title={open.title}
        onClick={open.onClick}
      >
        <Icon name="maximize-2" size={18} />
      </button>
    </div>
  );
}
