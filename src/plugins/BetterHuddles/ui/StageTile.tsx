// One person (or screen share) on the stage: their video, or their full-size
// profile photo while the camera is off, with a name pill and a glowing ring
// while they talk.

import { useHeld } from './useHeld.ts';
import { SharePen } from './SharePen.tsx';
import { isStale, keepLastFrame, type StageMedia } from './stageMedia.ts';
import { useCameraFade } from './useCameraFade.ts';
import { useTileVideo } from './useTileVideo.ts';
import { useTileZoom } from './useTileZoom.ts';
import { steadyRatio, tileIdentity, nameWithPronouns, tileTextScale, type StageEntry } from '../media/stageLayout.ts';
import { avatarHue, avatarInitials, memberDisplayName, memberPhotoUrl, memberPronouns } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';
import { stickers, type Sticker } from '../media/stickers.ts';
import { PeerMuteButton } from './PeerMuteButton.tsx';
import { useControlTip } from './useControlTip.ts';
import { ProfileLink } from './ProfileLink.tsx';
import { Icon } from './icons.tsx';

interface VideoTileProps {
  tileId: number;
  mirrored: boolean;
  /** A screen share rather than a camera. */
  share: boolean;
  /** Frozen until the connection can carry it again. */
  stale: boolean;
  /** Still waiting for its first picture. */
  pending: boolean;
  onRatio: (tileId: number, aspectRatio: number) => void;
  onGone: (video: HTMLVideoElement, mirrored: boolean) => void;
}

/** A <video> for one Chime tile; reports the stream's real shape so the layout can size the tile to it. */
function VideoTile({ tileId, mirrored, share, stale, pending, onRatio, onGone }: VideoTileProps) {
  const videoRef = useTileVideo(tileId, { onGone: (element) => onGone(element, mirrored) });

  // `resize` fires when the stream's dimensions change (camera rotated, window share resized...).
  const reportRatio = () => {
    const element = videoRef.current;
    if (element?.videoWidth && element.videoHeight) onRatio(tileId, element.videoWidth / element.videoHeight);
  };
  React.useEffect(() => {
    const element = videoRef.current;
    element?.addEventListener('resize', reportRatio);
    return () => element?.removeEventListener('resize', reportRatio);
  });

  // Muted: huddle audio plays through the session's own audio element, not per tile.
  return (
    <video
      ref={videoRef}
      className={mirrored ? 'sbh-video sbh-video--mirrored' : 'sbh-video'}
      data-pending={pending || undefined}
      data-share={share || undefined}
      data-stale={stale || undefined}
      autoPlay
      playsInline
      muted
      onLoadedMetadata={reportRatio}
    />
  );
}

export function StaleNote() {
  return (
    <div className="sbh-stale-note">
      <span>Reconnecting video…</span>
    </div>
  );
}

export function SpeakingBars() {
  return (
    <span className="sbh-bars" aria-label="Speaking">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

interface NamePillProps {
  userId: string | null;
  name: string;
  pronouns: string;
  speaking: boolean;
  muted: boolean;
  screenShare: boolean;
  /** "Invited", "Joining soon" or "Reconnecting…" for someone who isn't connected. */
  away: string;
  dropped: boolean;
}

/** "▮▮▮ Sofia Egan (they/them)"; bars animate while they talk. */
function NamePill({ userId, name, pronouns, speaking, muted, screenShare, away, dropped }: NamePillProps) {
  const title = screenShare ? `${name}'s screen` : name;
  let indicator: React.ReactNode = null;
  if (away) indicator = <Icon name={dropped ? 'wifi-off' : 'user-plus'} size={14} />;
  else if (screenShare) indicator = <Icon name="monitor-up" size={14} />;
  else if (muted)
    indicator = (
      <span className="sbh-pill-muted" aria-label="Muted">
        <Icon name="mic-off" size={14} />
      </span>
    );
  else if (speaking) indicator = <SpeakingBars />;
  return (
    <span className="sbh-pill" title={pronouns ? `${name} ${pronouns}` : name}>
      {indicator}
      <span className="sbh-pill-label">
        <strong>
          {userId ? (
            <ProfileLink userId={userId} label={`${name}’s profile`}>
              {title}
            </ProfileLink>
          ) : (
            title
          )}
        </strong>
        {pronouns && !screenShare && <span className="sbh-pill-pronouns">{pronouns}</span>}
      </span>
      {away && <span className="sbh-pill-away">{away}</span>}
    </span>
  );
}

function TileActions({
  attendeeId,
  name,
  isYou,
  canMute,
  muted,
  pinned,
  onTogglePin,
}: Pick<StageTileProps, 'isYou' | 'canMute' | 'muted' | 'onTogglePin'> & {
  attendeeId: string;
  name: string;
  pinned: boolean;
}) {
  const { call } = useHuddleUi();
  const pinLabel = (pinned ? 'Unpin ' : 'Pin ') + (isYou ? 'yourself' : name);
  const muteLabel = muted ? 'Unmute microphone' : 'Mute microphone';
  const muteTip = useControlTip(muteLabel);
  return (
    <div className="sbh-corner">
      {canMute &&
        (isYou ? (
          <button
            type="button"
            className="sbh-corner-button"
            aria-label={muteLabel}
            {...muteTip}
            onClick={call.toggleMute}
          >
            <Icon name={muted ? 'mic-off' : 'mic'} size={16} />
          </button>
        ) : (
          !muted && <PeerMuteButton attendeeId={attendeeId} name={name} className="sbh-corner-button" />
        ))}
      <button
        type="button"
        className="sbh-corner-button"
        aria-label={pinLabel}
        {...useControlTip(pinLabel)}
        aria-pressed={pinned}
        onClick={() => onTogglePin(attendeeId)}
      >
        <Icon name="pin" size={16} />
      </button>
    </div>
  );
}

export interface StageTileProps {
  entry: StageEntry;
  width: number;
  height: number;
  speaking: boolean;
  /** Chime's active-speaker detection says this tile has the floor. */
  activeSpeaker: boolean;
  muted: boolean;
  sticker?: Sticker;
  /** This tile is you (your camera, effect or photo). */
  isYou: boolean;
  /** Your own camera shows mirrored, like a mirror; not with an effect. */
  mirrorOwn: boolean;
  onRatio: (tileId: number, aspectRatio: number) => void;
  media: StageMedia;
  canMute: boolean;
  onTogglePin: (attendeeId: string) => void;
  outline: boolean;
  /** People's cameras are cropped to a square. */
  square: boolean;
  canDraw: boolean;
  canZoom: boolean;
  videoRatio: number;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}

export function StageTile({
  entry,
  width,
  height,
  speaking,
  activeSpeaker,
  muted,
  sticker,
  isYou,
  mirrorOwn,
  onRatio,
  media,
  canMute,
  onTogglePin,
  outline,
  square,
  canDraw,
  canZoom,
  videoRatio,
  expanded = false,
  onToggleExpanded,
}: StageTileProps) {
  const { useMember } = useHuddleUi();
  const { reconnecting } = useCallState();
  const member = useMember(entry.userId ?? '');
  const label = nameWithPronouns(entry.userId ? memberDisplayName(member) : 'Someone', memberPronouns(member));
  const photoUrl = memberPhotoUrl(member);
  const [ratio, setRatio] = React.useState(videoRatio);
  const [failedPhoto, setFailedPhoto] = React.useState('');
  const isScreenShare = entry.kind === 'video' && entry.tile.isContent;
  const tileRef = React.useRef<HTMLElement>(null);
  const { zoom, zoomed, reset, onPointerDown, dragged } = useTileZoom(tileRef, canZoom, height);
  const zoomTip = useControlTip('Reset zoom');
  const expandTitle = expanded
    ? 'Return to previous view (Escape)'
    : isScreenShare
      ? 'Expand screen share'
      : 'Expand camera';

  const waiting = entry.kind === 'waiting';
  const shimmer = useHeld(waiting, 300);
  const talking = useHeld(speaking, 450) && !muted && !isScreenShare;
  const hasFloor = activeSpeaker && talking;
  const dropped = entry.kind === 'photo' && !!entry.dropped;
  const away = dropped
    ? 'Reconnecting…'
    : entry.kind !== 'invited'
      ? ''
      : entry.status === 'joining-soon'
        ? 'Joining soon'
        : 'Invited';

  const camera = entry.kind === 'video' ? entry.tile : entry.kind === 'photo' ? entry.camera : undefined;
  const stale = entry.kind === 'video' && isStale(entry.tile, reconnecting);
  const identity = tileIdentity(entry);
  const frozenRef = useCameraFade(
    tileRef,
    identity,
    entry.kind === 'video' ? entry.tile.tileId : null,
    !isScreenShare,
    media,
  );

  // No photo: the person's colour fills the whole tile, like a photo would, with initials sized to it.
  const photo =
    photoUrl && failedPhoto !== photoUrl ? (
      <img
        className="sbh-photo"
        src={photoUrl}
        alt=""
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedPhoto(photoUrl)}
      />
    ) : (
      <span
        className="sbh-initial"
        aria-hidden="true"
        style={{
          fontSize: Math.round(Math.min(width, height) * 0.3),
          background: `hsl(${avatarHue(entry.userId ?? label.name)} 45% 38%)`,
        }}
      >
        {avatarInitials(label.name)}
      </span>
    );

  return (
    <figure
      ref={tileRef}
      data-zoomed={zoomed || undefined}
      data-stage-key={identity}
      data-fill={(!isScreenShare && (square || steadyRatio(width / height, ratio) !== ratio)) || undefined}
      className={`sbh-tile${talking && outline ? ' sbh-tile--speaking' : ''}${hasFloor ? ' sbh-tile--active-speaker' : ''}${away ? ' sbh-tile--away' : ''}${waiting ? ' sbh-tile--waiting' : ''}`}
      style={
        {
          width,
          height,
          '--sbh-scale': tileTextScale(width, height),
          '--sbh-zoom': zoomed
            ? `translate(${zoom.x * width}px, ${zoom.y * height}px) scale(${zoom.scale})`
            : undefined,
        } as React.CSSProperties
      }
    >
      {!isScreenShare && entry.userId && (
        <div className="sbh-photo-layer" inert={entry.kind === 'video'}>
          <ProfileLink userId={entry.userId} className="sbh-photo-link" label={`${label.name}’s profile`}>
            {photo}
          </ProfileLink>
        </div>
      )}
      {camera && (
        <VideoTile
          key={camera.tileId}
          tileId={camera.tileId}
          mirrored={camera.isLocal && !camera.isContent && mirrorOwn}
          share={camera.isContent}
          stale={stale}
          pending={entry.kind !== 'video'}
          onRatio={(tileId, next) => {
            setRatio(next);
            onRatio(tileId, next);
          }}
          onGone={(video, mirrored) => keepLastFrame(media.frames, identity, video, mirrored)}
        />
      )}
      {shimmer && <div className="sbh-shimmer" aria-hidden="true" />}
      <div className="sbh-frozen" ref={frozenRef} aria-hidden="true" />
      {stale && <StaleNote />}
      {isScreenShare && entry.attendeeId && (
        <SharePen target={entry.attendeeId} canDraw={canDraw} width={width} height={height} ratio={ratio} />
      )}
      {entry.kind === 'video' && onToggleExpanded && (
        <button
          type="button"
          className={isScreenShare ? 'sbh-share-expand' : 'sbh-share-expand sbh-camera-expand'}
          aria-label={
            expanded ? 'Return to previous view' : `Expand ${label.name}'s ${isScreenShare ? 'screen' : 'camera'}`
          }
          aria-pressed={expanded}
          onPointerDown={onPointerDown}
          onClick={(event) => {
            if (!event.detail || !dragged.current) onToggleExpanded();
          }}
          title={expandTitle}
        >
          <span>
            <Icon name={expanded ? 'minimize-2' : 'maximize-2'} size={18} />
          </span>
        </button>
      )}
      {entry.attendeeId && !isScreenShare && !dropped && (
        <TileActions
          attendeeId={entry.attendeeId}
          name={label.name}
          isYou={isYou}
          muted={muted}
          canMute={canMute}
          pinned={!!entry.pinned}
          onTogglePin={onTogglePin}
        />
      )}
      {zoomed && (
        <button type="button" className="sbh-zoom-level" aria-label="Reset zoom" {...zoomTip} onClick={reset}>
          {Math.round(zoom.scale * 100)}%
        </button>
      )}
      <figcaption className="sbh-caption">
        {sticker && !isScreenShare && (
          <span
            className="sbh-hand-badge"
            role="img"
            aria-label={stickers[sticker].label}
            title={stickers[sticker].label}
          >
            {stickers[sticker].emoji}
          </span>
        )}
        <NamePill
          userId={entry.kind === 'video' ? entry.userId : null}
          name={label.name}
          pronouns={label.pronouns}
          speaking={talking}
          muted={muted && !isScreenShare}
          screenShare={isScreenShare}
          away={away}
          dropped={dropped}
        />
      </figcaption>
    </figure>
  );
}
