// One person (or screen share) on the stage: their video, or their full-size
// profile photo while the camera is off, with a name pill and a glowing ring
// while they talk.

import { nameWithPronouns, tileTextScale, type StageEntry } from '../media/stageLayout.ts';
import { avatarHue, avatarInitials, memberDisplayName, memberPhotoUrl, memberPronouns } from './callText.ts';
import { useHuddleUi } from './context.ts';
import { Icon } from './icons.tsx';

interface VideoTileProps {
  tileId: number;
  mirrored: boolean;
  fit: 'cover' | 'contain';
  onRatio: (aspectRatio: number) => void;
}

/** A <video> for one Chime tile; reports the stream's real shape so the layout can size the tile to it. */
function VideoTile({ tileId, mirrored, fit, onRatio }: VideoTileProps) {
  const { call } = useHuddleUi();
  const videoRef = React.useRef<HTMLVideoElement>(null);

  React.useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    call.bindTile(tileId, element);
    return () => call.unbindTile(tileId);
  }, [call, tileId]);

  // `resize` fires when the stream's dimensions change (camera rotated, window share resized...).
  const reportRatio = () => {
    const element = videoRef.current;
    if (element?.videoWidth && element.videoHeight) onRatio(element.videoWidth / element.videoHeight);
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
      style={{ objectFit: fit }}
      autoPlay
      playsInline
      muted
      onLoadedMetadata={reportRatio}
    />
  );
}

interface NamePillProps {
  name: string;
  pronouns: string;
  speaking: boolean;
  muted: boolean;
  screenShare: boolean;
  /** "Invited" or "Joining soon" for someone who hasn't joined yet. */
  invite: string;
}

/** "▮▮▮ Sofia Egan (they/them)"; bars animate while they talk. */
function NamePill({ name, pronouns, speaking, muted, screenShare, invite }: NamePillProps) {
  let indicator: React.ReactNode = null;
  if (invite) indicator = <Icon name="user-plus" size={14} />;
  else if (screenShare) indicator = <Icon name="monitor-up" size={14} />;
  else if (muted)
    indicator = (
      <span className="sbh-pill-muted" aria-label="Muted">
        <Icon name="mic-off" size={14} />
      </span>
    );
  else if (speaking)
    indicator = (
      <span className="sbh-bars" aria-label="Speaking">
        <i />
        <i />
        <i />
        <i />
      </span>
    );
  return (
    <span className="sbh-pill" title={pronouns ? `${name} ${pronouns}` : name}>
      {indicator}
      <strong>{screenShare ? `${name}'s screen` : name}</strong>
      {pronouns && !screenShare && <span className="sbh-pill-pronouns">{pronouns}</span>}
      {invite && <span className="sbh-pill-invite">{invite}</span>}
    </span>
  );
}

/** On your own tile, shown while you hover it: opens the video effects editor. */
function SettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="sbh-corner-button sbh-corner-button--on-hover"
      onClick={onClick}
      title="Edit video effects"
      aria-label="Edit video effects"
    >
      <Icon name="settings" size={14} />
    </button>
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
  handRaised: boolean;
  /** This tile is you (your camera, effect or photo). */
  isYou: boolean;
  /** Your own camera shows mirrored, like a mirror; not with an effect. */
  mirrorOwn: boolean;
  onRatio: (aspectRatio: number) => void;
  onOpenSettings: () => void;
  compactShare: boolean;
  onToggleCompact: () => void;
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
  handRaised,
  isYou,
  mirrorOwn,
  onRatio,
  onOpenSettings,
  compactShare,
  onToggleCompact,
  expanded = false,
  onToggleExpanded,
}: StageTileProps) {
  const { useMember } = useHuddleUi();
  const member = useMember(entry.userId ?? '');
  const label = nameWithPronouns(entry.userId ? memberDisplayName(member) : 'Someone', memberPronouns(member));
  const photoUrl = memberPhotoUrl(member);
  const [failedPhoto, setFailedPhoto] = React.useState('');
  const isScreenShare = entry.kind === 'video' && entry.tile.isContent;
  const isOwnCamera = entry.kind === 'video' && entry.tile.isLocal && !entry.tile.isContent;
  const sizeLabel = compactShare ? 'Restore large screen share' : 'Show screen share as participant tile';
  const talking = speaking && !isScreenShare;
  const hasFloor = activeSpeaker && !isScreenShare;
  const invite = entry.kind !== 'invited' ? '' : entry.status === 'joining-soon' ? 'Joining soon' : 'Invited';

  let media: React.ReactNode;
  if (entry.kind === 'video') {
    media = (
      <VideoTile tileId={entry.tile.tileId} mirrored={isOwnCamera && mirrorOwn} fit="contain" onRatio={onRatio} />
    );
  } else if (photoUrl && failedPhoto !== photoUrl) {
    media = (
      <img
        className="sbh-photo"
        src={photoUrl}
        alt=""
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedPhoto(photoUrl)}
      />
    );
  } else {
    // No photo: the person's colour fills the whole tile, like a photo would, with initials sized to it.
    media = (
      <div
        className="sbh-initial"
        aria-hidden="true"
        style={{
          fontSize: Math.round(Math.min(width, height) * 0.3),
          background: `hsl(${avatarHue(entry.userId ?? label.name)} 45% 38%)`,
        }}
      >
        {avatarInitials(label.name)}
      </div>
    );
  }

  return (
    <figure
      className={`sbh-tile${talking || hasFloor ? ' sbh-tile--speaking' : ''}${hasFloor ? ' sbh-tile--active-speaker' : ''}${invite ? ' sbh-tile--invited' : ''}`}
      style={{ width, height, '--sbh-scale': tileTextScale(width, height) } as React.CSSProperties}
    >
      {media}
      {isScreenShare && onToggleExpanded && (
        <button
          type="button"
          className="sbh-share-expand"
          aria-label={expanded ? 'Return to grid' : `Expand ${label.name}'s screen`}
          aria-pressed={expanded}
          onClick={onToggleExpanded}
          title={expanded ? 'Return to grid (Escape)' : 'Expand screen share'}
        >
          <span>
            <Icon name={expanded ? 'minimize-2' : 'maximize-2'} size={18} />
          </span>
        </button>
      )}
      {isScreenShare && !expanded && (
        <button
          type="button"
          className="sbh-share-size"
          title={sizeLabel}
          aria-label={`${sizeLabel} (${label.name})`}
          onClick={onToggleCompact}
        >
          <Icon name={compactShare ? 'monitor-up' : 'grid-3x3'} size={18} />
        </button>
      )}
      {isYou && !isScreenShare && (
        <div className="sbh-corner">
          <SettingsButton onClick={onOpenSettings} />
        </div>
      )}
      <figcaption className="sbh-caption">
        {handRaised && !isScreenShare && (
          <span className="sbh-hand-badge" role="img" aria-label="Hand raised" title="Hand raised">
            <Icon name="hand" size={14} />
          </span>
        )}
        <NamePill
          name={label.name}
          pronouns={label.pronouns}
          speaking={talking}
          muted={muted && !isScreenShare}
          screenShare={isScreenShare}
          invite={invite}
        />
      </figcaption>
    </figure>
  );
}
