import { useControlTip } from './useControlTip.ts';
// The mini huddle card (picture in picture and the bottom of Slack's sidebar):
// who's talking, how long you've been in, the main controls, and on click a
// small view of who's in the call.

import { buttonKeys, cardButtons } from '../meta.ts';
import type { VideoTile } from '../media/mediaSession.ts';
import { buildStageEntries, type StageEntry } from '../media/stageLayout.ts';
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
import { MoreMenu, useControlSpecs, type ControlError, type ControlSpec, type Tone } from './Controls.tsx';
import type { CallDialogs } from './dialogs.ts';
import { miniView, nextFeaturedSpeaker, orderSpeakers } from './featured.ts';
import { Icon } from './icons.tsx';
import { useElementSize } from './useElementSize.ts';

const STREAM_CHECK_MS = 1_000;
const MINI_GAP = 4;
const SELF_VIEW_HOLD_MS = 1_500;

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

/** True while `on`, and for `ms` after it goes off. */
function useHeld(on: boolean, ms: number): boolean {
  const [held, setHeld] = React.useState(on);
  React.useEffect(() => {
    if (on) return setHeld(true);
    const timer = setTimeout(() => setHeld(false), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return on || held;
}

/** Who the collapsed card features; while that's you talking with your camera on, your camera fades in over your photo. */
function CardFace({ userId, speaking }: { userId: string | null; speaking: boolean }) {
  const state = useCallState();
  const mirrorOwn = useMirrorOwnVideo();
  const camera = state.tiles.find((tile) => tile.isLocal && !tile.isContent);
  // Held through the pauses between words, so it doesn't flicker.
  const showCamera = useHeld(Boolean(camera) && speaking && userId === state.localUserId, SELF_VIEW_HOLD_MS);
  return (
    <span className="sbh-card-face">
      <Avatar userId={userId} size={32} speaking={speaking} />
      {camera && (
        <span className={showCamera ? 'sbh-card-face-video sbh-card-face-video--shown' : 'sbh-card-face-video'}>
          <StreamVideo tile={camera} mirrored={mirrorOwn} />
        </span>
      )}
    </span>
  );
}

interface MiniCellProps {
  entry: StageEntry;
  you: boolean;
  speaking: boolean;
  muted: boolean;
  mirrorOwn: boolean;
  avatarSize: number;
}

function MiniCell({ entry, you, speaking, muted, mirrorOwn, avatarSize }: MiniCellProps) {
  const share = entry.kind === 'video' && entry.tile.isContent;
  const classes = ['sbh-mini-cell'];
  if (share) classes.push('sbh-mini-cell--share');
  else if (speaking) classes.push('sbh-mini-cell--speaking');
  return (
    <div className={classes.join(' ')}>
      {entry.kind === 'video' ? (
        <StreamVideo tile={entry.tile} mirrored={entry.tile.isLocal && !share && mirrorOwn} />
      ) : (
        <Avatar userId={entry.userId} size={avatarSize} speaking={false} />
      )}
      {entry.userId && (
        <span className="sbh-speaker-name">
          {share ? <Icon name="monitor-up" size={14} /> : muted && <Icon name="mic-off" size={12} />}
          <SpeakerName userId={entry.userId} you={you} />
        </span>
      )}
    </div>
  );
}

/** Who's in the call, small: someone else's screen share, or up to four people (cameras first) and a count of the rest. */
export function MiniStage({ source }: { source: string }) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const mirrorOwn = useMirrorOwnVideo();
  const ref = React.useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  // Chime forgets a speaker once everyone's quiet; the last slot keeps them until someone else talks.
  const lastSpeaker = React.useRef<string | null>(null);
  if (state.activeSpeaker && state.activeSpeaker !== state.localAttendeeId) lastSpeaker.current = state.activeSpeaker;
  const local = state.localUserId ? { attendeeId: state.localAttendeeId, userId: state.localUserId } : null;
  const entries = state.status === 'connected' ? buildStageEntries(state.tiles, state.attendees, local) : [];
  const view = miniView(entries, lastSpeaker.current);
  const count = view.kind === 'share' ? 1 : Math.max(1, view.cells.length + (view.more ? 1 : 0));
  const columns = count > 1 ? 2 : 1;
  const rows = count > 2 ? 2 : 1;
  const cellWidth = (size.width - (columns - 1) * MINI_GAP) / columns;
  const cellHeight = Math.max(0, (size.height - (rows - 1) * MINI_GAP) / rows);
  const avatarSize = Math.round(Math.min(96, Math.max(24, Math.min(cellWidth, cellHeight) * 0.5)));

  // Only download as much resolution as a cell shows; nothing once it's gone.
  React.useEffect(() => call.setVideoDisplayHeight(cellHeight, source), [call, cellHeight, source]);
  React.useEffect(() => () => call.setVideoDisplayHeight(0, source), [call, source]);

  const isLocal = (entry: StageEntry) =>
    entry.attendeeId ? entry.attendeeId === state.localAttendeeId : entry.userId === state.localUserId;
  const cell = (entry: StageEntry) => (
    <MiniCell
      key={entry.key}
      entry={entry}
      you={isLocal(entry)}
      speaking={
        entry.attendeeId
          ? state.speakingAttendees.has(entry.attendeeId)
          : Boolean(entry.userId && state.speaking.has(entry.userId))
      }
      muted={isLocal(entry) ? state.muted : Boolean(entry.attendeeId && state.mutedAttendees.has(entry.attendeeId))}
      mirrorOwn={mirrorOwn}
      avatarSize={avatarSize}
    />
  );
  return (
    <div className={`sbh-mini sbh-mini--${count}`} ref={ref}>
      {view.kind === 'share' ? (
        cell(view.entry)
      ) : view.cells.length ? (
        view.cells.map(cell)
      ) : (
        <div className="sbh-mini-cell">
          <Avatar userId={state.localUserId || null} size={avatarSize} speaking={false} />
        </div>
      )}
      {view.kind === 'people' && view.more > 0 && (
        <div className="sbh-mini-cell sbh-mini-more" title={`${view.more} more in the huddle`}>
          +{view.more}
        </div>
      )}
    </div>
  );
}

interface HuddleCardProps {
  expanded: boolean;
  onToggle: () => void;
  /** Picture in picture drags its window by the card; true when the press became a drag, not a click. */
  wasDragged?: () => boolean;
  dialogs: CallDialogs;
  onControlError: ControlError;
  errorNotice?: string;
  onMenuOpen?: () => void;
}

/** The open button: the full call in Slack, the call's own window, or (in picture in picture) back to Slack. */
function useOpenAction() {
  const { surface, useCallSurface, openFullCall, openCall } = useHuddleUi();
  const callSurface = useCallSurface();
  if (surface === 'pip')
    return { label: 'Return to full huddle', title: 'Return to full huddle', onClick: openFullCall };
  if (callSurface === 'slack') return { label: 'Open huddle', title: 'Open huddle (Control-H)', onClick: openCall };
  const label = callSurface === 'pip' ? 'Show picture in picture' : 'Show huddle window';
  return { label, title: `${label} (Control-H)`, onClick: openCall };
}

const TONE_CLASS: Record<Tone, string> = {
  default: '',
  active: ' sbh-card-action--active',
  off: ' sbh-card-action--off',
  danger: ' sbh-card-action--danger',
};

function CardButton({ label, icon, onClick, pressed, tone = 'default', disabled }: ControlSpec) {
  return (
    <button
      type="button"
      className={`sbh-card-action${TONE_CLASS[tone]}`}
      aria-label={label}
      {...useControlTip(label)}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

function CardControls({
  dialogs,
  onControlError,
  onMenuOpen,
}: Omit<HuddleCardProps, 'expanded' | 'onToggle' | 'wasDragged'>) {
  const { call } = useHuddleUi();
  const specs = useControlSpecs(onControlError, dialogs);
  const keys = cardButtons(useHuddleUi().useSettings().cardButtons);
  return (
    <div className="sbh-card-controls" role="toolbar" aria-label="Huddle controls">
      {keys.map((key) => (
        <CardButton key={key} {...specs[key]} />
      ))}
      <MoreMenu
        specs={specs}
        keys={buttonKeys.filter((k) => !keys.includes(k))}
        card
        dialogs={dialogs}
        onControlError={onControlError}
        onOpen={onMenuOpen}
      />
      <CardButton label="Leave huddle" icon="phone-off" tone="danger" onClick={() => void call.leave()} />
    </div>
  );
}

export function HuddleCard({ expanded, onToggle, wasDragged, ...controls }: HuddleCardProps) {
  const { conversationLabel, openThreadInSlack } = useHuddleUi();
  const open = useOpenAction();
  const state = useCallState();
  const connected = state.status === 'connected';
  const now = useNow(1000, connected);
  const { speakers, featured } = useFeaturedSpeaker();
  const where = conversationLabel(state.channelId);
  const callNotice = useHuddleUi().useCallNotice();
  const notice = controls.errorNotice || callNotice;
  const subtitle = connected ? `${where} · ${formatElapsed((now - state.connectedAt) / 1000)}` : where;
  const toggle = () => {
    if (wasDragged?.()) return;
    onToggle();
  };
  return (
    <>
      <div
        className={expanded ? 'sbh-card sbh-card--expanded' : 'sbh-card'}
        onClick={(event) => {
          if (!(event.target as Element).closest('.sbh-card-action')) toggle();
        }}
      >
        <div className="sbh-card-main">
          {!expanded && (
            <button
              type="button"
              className="sbh-card-avatar-button"
              aria-label="Show video"
              onClick={(event) => {
                event.stopPropagation();
                toggle();
              }}
            >
              <CardFace userId={featured} speaking={Boolean(featured && speakers.includes(featured))} />
            </button>
          )}
          <span className="sbh-card-text">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={(event) => {
                event.stopPropagation();
                toggle();
              }}
            >
              {notice ? (
                <strong role="status" title={notice}>
                  {notice}
                </strong>
              ) : connected ? (
                <TalkingTitle speakers={speakers} count={callAttendees(state).length} />
              ) : (
                <strong>Connecting…</strong>
              )}
            </button>
            <button
              type="button"
              className="sbh-subtitle"
              title="Open huddle thread"
              disabled={!connected}
              onClick={(event) => {
                event.stopPropagation();
                if (!wasDragged?.())
                  void openThreadInSlack().catch((error) => controls.onControlError("Couldn't open the thread", error));
              }}
            >
              {subtitle}
            </button>
          </span>
        </div>
        <button
          type="button"
          className="sbh-card-action"
          aria-label={open.label}
          {...useControlTip(open.title)}
          onClick={open.onClick}
        >
          <Icon name="maximize-2" size={18} />
        </button>
      </div>
      <CardControls {...controls} />
    </>
  );
}
