import { useControlTip } from './useControlTip.ts';
import { useHeld } from './useHeld.ts';
// The mini huddle card (picture in picture and the bottom of Slack's sidebar):
// who's talking, how long you've been in, the main controls, and on click a
// small view of who's in the call.

import { buttonKeys, cardButtons } from '../meta.ts';
import type { VideoTile } from '../media/mediaSession.ts';
import { buildStageEntries, type StageEntry } from '../media/stageLayout.ts';
import { cardToast } from '../toasts.ts';
import {
  avatarHue,
  callAttendees,
  avatarInitials,
  memberDisplayName,
  memberPhotoUrl,
  talkingTitle,
} from './callText.ts';
import { useCallState, useHuddleUi, useMirrorOwnVideo } from './context.ts';
import {
  MoreMenu,
  ShareAudioBadge,
  useControlSpecs,
  type ControlError,
  type ControlSpec,
  type Tone,
} from './Controls.tsx';
import { ElapsedTime } from './ElapsedTime.tsx';
import type { CallDialogs } from './dialogs.ts';
import { cardFace, miniChoices, miniView } from './featured.ts';
import { ProfileLink } from './ProfileLink.tsx';
import { Icon } from './icons.tsx';
import { useElementSize } from './useElementSize.ts';
import { isStale } from './stageMedia.ts';
import { StaleNote } from './StageTile.tsx';
import { useTileVideo } from './useTileVideo.ts';
import { useToastView } from './useToasts.ts';

const MINI_GAP = 4;
const SPEAKER_HOLD_MS = 2000;

/** Who's talking, kept through short pauses so the card doesn't flicker. */
function useRecentSpeakers(): Set<string> {
  const { speaking, muted, localUserId, participants } = useCallState();
  const talking = speaking.size > 0;
  const last = React.useRef(speaking);
  React.useEffect(() => {
    if (talking) last.current = speaking;
  }, [speaking, talking]);
  const held = useHeld(talking, SPEAKER_HOLD_MS);
  if (talking || !held) return speaking;
  return new Set([...last.current].filter((id) => participants.includes(id) && !(muted && id === localUserId)));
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

function StreamVideo({ tile, mirrored }: { tile: VideoTile; mirrored: boolean }) {
  const videoRef = useTileVideo(tile.tileId, { preview: true });
  const { reconnecting } = useCallState();
  return (
    <video
      ref={videoRef}
      className={mirrored ? 'sbh-video sbh-video--mirrored' : 'sbh-video'}
      data-share={tile.isContent || undefined}
      data-stale={isStale(tile, reconnecting) || undefined}
      autoPlay
      playsInline
      muted
    />
  );
}

function CardFace({ link, speakers }: { link: boolean; speakers: Set<string> }) {
  const { userId, camera } = cardFace(useCallState());
  const speaking = speakers.has(userId);
  const mirrorOwn = useMirrorOwnVideo();
  const face = (
    <span className="sbh-card-face">
      <Avatar userId={userId} size={32} speaking={speaking} />
      {camera && (
        <span key={camera.tileId} className="sbh-card-face-video">
          <StreamVideo tile={camera} mirrored={camera.isLocal && mirrorOwn} />
        </span>
      )}
    </span>
  );
  return link && userId ? (
    <ProfileLink className="sbh-card-profile" userId={userId} label="Open speaker profile">
      {face}
    </ProfileLink>
  ) : (
    face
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
  const { reconnecting } = useCallState();
  const classes = ['sbh-mini-cell'];
  if (share) classes.push('sbh-mini-cell--share');
  else if (speaking) classes.push('sbh-mini-cell--speaking');
  return (
    <div className={classes.join(' ')}>
      {entry.kind === 'video' ? (
        <StreamVideo tile={entry.tile} mirrored={entry.tile.isLocal && !share && mirrorOwn} />
      ) : (
        <ProfileLink className="sbh-mini-profile" userId={entry.userId} label="Open profile">
          <Avatar userId={entry.userId} size={avatarSize} speaking={false} />
        </ProfileLink>
      )}
      {entry.kind === 'video' && isStale(entry.tile, reconnecting) && <StaleNote />}
      {entry.userId && (
        <ProfileLink userId={entry.userId} className="sbh-speaker-name">
          {share ? <Icon name="monitor-up" size={14} /> : muted && <Icon name="mic-off" size={12} />}
          <SpeakerName userId={entry.userId} you={you} />
        </ProfileLink>
      )}
    </div>
  );
}

interface MiniStageProps {
  source: string;
  /** What to show; see `miniView`. */
  chosen: string;
  /** Drawn on top, given what can be shown on its own, what is, and the width. */
  children: (choices: StageEntry[], shown: string, width: number) => React.ReactNode;
}

/** Who's in the call, small: someone else's screen share, or up to four people (cameras first) and a count of the rest. */
export function MiniStage({ source, chosen, children }: MiniStageProps) {
  const { call } = useHuddleUi();
  const state = useCallState();
  const mirrorOwn = useMirrorOwnVideo();
  const ref = React.useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  // Chime forgets a speaker once everyone's quiet; the last slot keeps them until someone else talks.
  const lastSpeaker = React.useRef<string | null>(null);
  if (state.activeSpeaker && state.activeSpeaker !== state.localAttendeeId) lastSpeaker.current = state.activeSpeaker;
  const local = state.localUserId ? { attendeeId: state.localAttendeeId, userId: state.localUserId } : null;
  const entries =
    state.status === 'connected'
      ? buildStageEntries(state.tiles, state.attendees, local, {
          pinnedAttendees: state.pinnedAttendees,
        })
      : [];
  const view = miniView(entries, lastSpeaker.current, chosen);
  const count = view.kind === 'one' ? 1 : Math.max(1, view.cells.length + (view.more ? 1 : 0));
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
    <>
      <div className={`sbh-mini sbh-mini--${count}`} ref={ref}>
        {view.kind === 'one' ? (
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
      {children(miniChoices(entries), view.kind === 'one' ? view.entry.key : 'grid', size.width)}
    </>
  );
}

interface HuddleCardProps {
  expanded: boolean;
  onToggle?: () => void;
  dialogs: CallDialogs;
  onControlError: ControlError;
  /** Everyone's tile is in view, so joins and raised hands show there. */
  seesEveryone?: boolean;
  onMenuChange?: (open: boolean) => void;
}

/** The open button: the full call in Slack, the call's own window, or (in picture in picture) back to Slack. */
function useOpenAction() {
  const { surface, useCallSurface, openFullCall, openCall } = useHuddleUi();
  const callSurface = useCallSurface();
  if (surface === 'pip')
    return {
      label: 'Return to full huddle',
      title: 'Return to full huddle',
      icon: 'maximize-2' as const,
      onClick: openFullCall,
    };
  if (callSurface === 'slack')
    return {
      label: 'Open huddle',
      title: 'Open huddle (Control-H)',
      icon: 'maximize-2' as const,
      onClick: openCall,
    };
  const label = callSurface === 'pip' ? 'Show picture in picture' : 'Show huddle window';
  return { label, title: `${label} (Control-H)`, icon: 'app-window' as const, onClick: openCall };
}

const TONE_CLASS: Record<Tone, string> = {
  default: '',
  active: ' sbh-card-action--active',
  off: ' sbh-card-action--off',
  danger: ' sbh-card-action--danger',
};

function CardButton({
  sharingAudio,
  label,
  icon,
  onClick,
  popoverTarget,
  pressed,
  tone = 'default',
  disabled,
}: ControlSpec) {
  return (
    <button
      type="button"
      className={`sbh-card-action${TONE_CLASS[tone]}`}
      aria-label={label}
      {...useControlTip(label)}
      aria-pressed={pressed}
      disabled={disabled}
      popoverTarget={popoverTarget}
      onClick={popoverTarget ? undefined : onClick}
    >
      <Icon name={icon} size={18} />
      {sharingAudio && <ShareAudioBadge />}
    </button>
  );
}

function CardControls({
  dialogs,
  onControlError,
  onMenuChange,
}: Pick<HuddleCardProps, 'dialogs' | 'onControlError' | 'onMenuChange'>) {
  const { call, surface, useSettings } = useHuddleUi();
  const specs = useControlSpecs(onControlError, dialogs);
  const { cardButtons: saved, showSharePen, allowDrawing } = useSettings();
  const keys = cardButtons(saved);
  const { screenSharing } = useCallState();
  const drawing = React.useSyncExternalStore(call.annotations.pen.subscribe, call.annotations.pen.get);
  const overlay = React.useSyncExternalStore(call.annotations.overlay.subscribe, call.annotations.overlay.get);
  if (surface === 'pip' && screenSharing && !keys.includes('pinShare')) keys.unshift('pinShare');
  return (
    <div className="sbh-card-controls" role="toolbar" aria-label="Huddle controls">
      {keys.map((key) => (
        <CardButton key={key} {...specs[key]} />
      ))}
      {surface === 'pip' && screenSharing && overlay && allowDrawing && showSharePen && (
        <CardButton
          label={drawing ? 'Stop drawing' : 'Draw on my screen'}
          icon="pencil"
          pressed={drawing}
          tone={drawing ? 'active' : 'default'}
          onClick={() => call.annotations.pen.set(!drawing)}
        />
      )}
      <MoreMenu
        specs={specs}
        keys={buttonKeys.filter((k) => !keys.includes(k))}
        card
        dialogs={dialogs}
        onControlError={onControlError}
        onMenuChange={onMenuChange}
      />
      <CardButton label="Leave huddle" icon="phone-off" tone="danger" onClick={() => void call.leave()} />
    </div>
  );
}

export function HuddleCard({ expanded, onToggle, seesEveryone = false, ...controls }: HuddleCardProps) {
  const ui = useHuddleUi();
  const { conversationLabel, openThreadInSlack, surface, toasts, useTopic } = ui;
  const topic = useTopic();
  const open = useOpenAction();
  const state = useCallState();
  const connected = state.status === 'connected';
  const speakers = useRecentSpeakers();
  const where = conversationLabel(state.channelId);
  const all = React.useSyncExternalStore(toasts.subscribe, toasts.get);
  const { toast, waiting } = cardToast(all, { surface, callSurface: ui.useCallSurface(), seesEveryone });
  const { ref, handlers } = useToastView<HTMLDivElement>(toast ? [toast] : [], waiting);
  const notice = toast && !toast.quiet ? toast : null;
  const title = toast ? (
    <strong role="status" title={toast.text}>
      {toast.text}
    </strong>
  ) : state.reconnecting ? (
    <strong role="status">Reconnecting…</strong>
  ) : connected && surface === 'pip' && topic && !speakers.size ? (
    <strong title={topic}>{topic}</strong>
  ) : connected ? (
    <TalkingTitle speakers={[...speakers]} count={callAttendees(state).length} />
  ) : (
    <strong>{state.rejoining ? 'Rejoining…' : 'Connecting…'}</strong>
  );
  const action = notice
    ? {
        label: 'Dismiss message',
        title: 'Dismiss message',
        icon: 'x' as const,
        onClick: () => toasts.dismiss(notice.id),
      }
    : open;
  const person = toast?.quiet && toast.userIds?.[0];
  const face = person ? (
    <span className="sbh-card-face">
      <Avatar userId={person} size={32} speaking={false} />
    </span>
  ) : (
    <CardFace link={!onToggle} speakers={speakers} />
  );
  return (
    <>
      <div
        ref={ref}
        {...handlers}
        className={expanded ? 'sbh-card sbh-card--expanded' : 'sbh-card'}
        data-notice={notice ? '' : undefined}
        data-quiet-notice={toast?.quiet ? '' : undefined}
        onClick={
          onToggle
            ? (event) => {
                if (!(event.target as Element).closest('button')) onToggle();
              }
            : undefined
        }
      >
        <div className="sbh-card-main">
          {!expanded &&
            (onToggle ? (
              <button type="button" className="sbh-card-avatar-button" aria-label="Show video" onClick={onToggle}>
                {face}
              </button>
            ) : (
              face
            ))}
          <span className="sbh-card-text">
            {onToggle ? (
              <button type="button" aria-expanded={expanded} onClick={onToggle}>
                {title}
              </button>
            ) : (
              title
            )}
            <button
              type="button"
              className="sbh-subtitle"
              title="Open huddle thread"
              disabled={!connected}
              onClick={() =>
                void openThreadInSlack().catch((error) => controls.onControlError("Couldn't open the thread", error))
              }
            >
              {where}
              {connected && (
                <>
                  {' · '}
                  <ElapsedTime connectedAt={state.connectedAt} />
                </>
              )}
            </button>
          </span>
          {surface === 'pip' && connected && (state.screenSharing || state.muted) && (
            <span className="sbh-pip-status">
              {state.screenSharing && (
                <span role="img" aria-label="You are sharing your screen">
                  <Icon name="monitor-up" size={16} />
                </span>
              )}
              {state.muted && (
                <span className="sbh-pip-muted" role="img" aria-label="Your microphone is muted">
                  <Icon name="mic-off" size={16} />
                </span>
              )}
            </span>
          )}
        </div>
        {notice && waiting.length > 0 && (
          <span className="sbh-card-more" role="img" aria-label={`${waiting.length} more`}>
            +{waiting.length}
          </span>
        )}
        {notice?.action && (
          <button
            type="button"
            className="sbh-toast-action"
            onClick={() => {
              toasts.dismiss(notice.id);
              notice.action!.run(ui);
            }}
          >
            {notice.action.label}
          </button>
        )}
        <button
          type="button"
          className="sbh-card-action"
          aria-label={action.label}
          {...useControlTip(action.title)}
          onClick={action.onClick}
        >
          <Icon name={action.icon} size={18} />
        </button>
      </div>
      <CardControls {...controls} />
    </>
  );
}
