// One person (or screen share) on the stage: their video, or their full-size
// profile photo while the camera is off, with a name pill and a glowing ring
// while they talk.

import { useHeld } from './useHeld.ts';
import { SharePen } from './SharePen.tsx';
import { keepLastFrame, type StageMedia } from './stageMedia.ts';
import { useCameraFade } from './useCameraFade.ts';
import { useTileVideo } from './useTileVideo.ts';
import { useTileZoom } from './useTileZoom.ts';
import { tileIdentity, nameWithPronouns, tileTextScale, type StageEntry } from '../media/stageLayout.ts';
import { avatarHue, avatarInitials, memberDisplayName, memberPhotoUrl, memberPronouns } from './callText.ts';
import { useHuddleUi } from './context.ts';
import { stickers, type Sticker } from '../media/stickers.ts';
import { PeerMuteButton } from './PeerMuteButton.tsx';
import { useControlTip } from './useControlTip.ts';
import { ProfileLink } from './ProfileLink.tsx';
import { Icon } from './icons.tsx';

interface VideoTileProps {
  tileId: number;
  mirrored: boolean;
  /** Still waiting for its first picture. */
  pending: boolean;
  onRatio: (tileId: number, aspectRatio: number) => void;
  onGone: (video: HTMLVideoElement, mirrored: boolean) => void;
}

/** A <video> for one Chime tile; reports the stream's real shape so the layout can size the tile to it. */
function VideoTile({ tileId, mirrored, pending, onRatio, onGone }: VideoTileProps) {
  const videoRef = useTileVideo(tileId);
  const onGoneRef = React.useRef((_: HTMLVideoElement) => {});
  onGoneRef.current = (element) => onGone(element, mirrored);

  React.useLayoutEffect(() => {
    const element = videoRef.current;
    const view = element?.ownerDocument.defaultView;
    const source = view && Object.getOwnPropertyDescriptor(view.HTMLMediaElement.prototype, 'srcObject');
    if (!element || !source) return;
    // Chime empties the element before it says the camera went off.
    Object.defineProperty(element, 'srcObject', {
      configurable: true,
      get: () => source.get!.call(element),
      set(stream) {
        if (!stream) onGoneRef.current(element);
        source.set!.call(element, stream);
      },
    });
    return () => onGoneRef.current(element);
  }, []);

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
      autoPlay
      playsInline
      muted
      onLoadedMetadata={reportRatio}
    />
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
  onShareFullscreen?: () => void;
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
  onShareFullscreen,
}: StageTileProps) {
  const { useMember, document: uiDocument } = useHuddleUi();
  const member = useMember(entry.userId ?? '');
  const label = nameWithPronouns(entry.userId ? memberDisplayName(member) : 'Someone', memberPronouns(member));
  const photoUrl = memberPhotoUrl(member);
  const [failedPhoto, setFailedPhoto] = React.useState('');
  const isScreenShare = entry.kind === 'video' && entry.tile.isContent;
  const tileRef = React.useRef<HTMLElement>(null);
  const { zoom, zoomed, reset, onPointerDown, dragged } = useTileZoom(tileRef, canZoom, height);
  const zoomTip = useControlTip('Reset zoom');
  const timer = React.useRef<number>(undefined);
  const view = uiDocument.defaultView!;
  React.useEffect(() => () => view.clearTimeout(timer.current), [view, entry.key, expanded]);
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
      data-square={(square && !isScreenShare) || undefined}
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
          pending={entry.kind !== 'video'}
          onRatio={onRatio}
          onGone={(video, mirrored) => keepLastFrame(media.frames, identity, video, mirrored)}
        />
      )}
      {shimmer && <div className="sbh-shimmer" aria-hidden="true" />}
      <div className="sbh-frozen" ref={frozenRef} aria-hidden="true" />
      {isScreenShare && entry.attendeeId && (
        <SharePen target={entry.attendeeId} canDraw={canDraw} width={width} height={height} ratio={videoRatio} />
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
            view.clearTimeout(timer.current);
            if (event.detail && dragged.current) return;
            if (!isScreenShare || !onShareFullscreen || !event.detail) return onToggleExpanded();
            if (event.detail === 1) timer.current = view.setTimeout(onToggleExpanded, 280);
          }}
          onDoubleClick={
            isScreenShare && onShareFullscreen
              ? () => {
                  view.clearTimeout(timer.current);
                  onShareFullscreen();
                }
              : undefined
          }
          title={
            isScreenShare && onShareFullscreen ? expandTitle + ' · Double-click to toggle full screen' : expandTitle
          }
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
