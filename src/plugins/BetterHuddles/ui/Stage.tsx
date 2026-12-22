import {
  buildStageEntries,
  prioritizeHands,
  groupParticipants,
  hiddenAttendees,
  DEFAULT_VIDEO_ASPECT_RATIO,
  captionGrid,
  MAX_PARTICIPANT_TILE_HEIGHT,
  MIN_PARTICIPANT_TILE_HEIGHT,
  PARTICIPANT_ASPECT_RATIO,
  stageSections,
  sharingView,
  stripTileSize,
  type StageEntry,
} from '../media/stageLayout.ts';
import { useCallState, useHuddleUi, useMirrorOwnVideo } from './context.ts';
import { callAttendees, memberDisplayName, memberPhotoUrl } from './callText.ts';
import { Captions } from './Captions.tsx';
import { Avatar } from './HuddleCard.tsx';
import { Icon } from './icons.tsx';
import { PersonAvatar } from './PersonAvatar.tsx';
import { ProfileLink } from './ProfileLink.tsx';
import { StageTile, SpeakingBars } from './StageTile.tsx';
import { useHeld } from './useHeld.ts';
import { useElementSize } from './useElementSize.ts';

const TILE_GAP = 12;

type SpeakerProps = { userId: string; speaking: boolean };

function SpeakerPill({ userId, speaking }: SpeakerProps) {
  const member = useHuddleUi().useMember(userId);
  const name = memberDisplayName(member);
  return (
    <ProfileLink userId={userId} className="sbh-hidden-speaker" label={`${name}’s profile`}>
      <PersonAvatar userId={userId} name={name} photo={memberPhotoUrl(member)} />
      <strong>{name}</strong>
      {speaking && <SpeakingBars />}
    </ProfileLink>
  );
}

function HiddenSpeaker(props: SpeakerProps) {
  return useHeld(props.speaking, 5000) ? <SpeakerPill {...props} /> : null;
}

/** While the call connects: you, a pulse, and which huddle it is. */
function Connecting() {
  const state = useCallState();
  const { conversationLabel } = useHuddleUi();
  return (
    <div className="sbh-connecting" role="status">
      <span className="sbh-connecting-avatar">
        {state.localUserId ? (
          <Avatar userId={state.localUserId} size={96} speaking={false} />
        ) : (
          <span className="sbh-connecting-icon">
            <Icon name="headphones" size={36} />
          </span>
        )}
      </span>
      <strong>{state.rejoining ? 'Rejoining…' : 'Connecting…'}</strong>
      <span>Huddle in {conversationLabel(state.channelId)}</span>
    </div>
  );
}

interface TileRenderer {
  (entry: StageEntry, width: number, height: number): React.ReactNode;
}

export function useStageView() {
  const { call, useSettings, useInvitees } = useHuddleUi();
  const { hideNonVideo, showInvitedTiles, gridShares, firstShare } = useSettings();
  const invitees = useInvitees();
  const state = useCallState();
  const [selection, select] = React.useState('');
  const local = state.localUserId ? { attendeeId: state.localAttendeeId, userId: state.localUserId } : null;
  const hidePhotos = hideNonVideo && state.tiles.length > 0;
  const entries =
    state.status === 'connected'
      ? buildStageEntries(state.tiles, state.attendees, local, {
          hideNonVideo: hidePhotos,
          raisedHands: state.raisedHands,
          pinnedAttendees: state.pinnedAttendees,
          invitees: showInvitedTiles ? invitees : [],
        })
      : [];
  const chosen = sharingView(
    selection,
    state.tiles.filter((tile) => tile.isContent),
    gridShares,
    firstShare,
    state.pinnedAttendees.size > 0,
  );
  const sections = stageSections(prioritizeHands(entries, state.raisedHands), chosen);
  const { expanded, featured } = sections;
  React.useEffect(() => {
    if (!expanded && (!featured.length || (chosen !== 'grid' && chosen !== 'shares'))) select('');
  }, [chosen, expanded?.key, featured.length]);
  const togglePin = (id: string) => {
    if (!state.pinnedAttendees.has(id) || (expanded?.attendeeId === id && expanded.pinned)) select('');
    call.togglePin(id);
  };
  return { ...sections, state, entries, hidePhotos, chosen, select, togglePin };
}

export function PipStage() {
  return <Stage view={useStageView()} />;
}

export function Stage({ view }: { view: ReturnType<typeof useStageView> }) {
  const { call, surface, useSettings, canMute } = useHuddleUi();
  const {
    participantSide,
    compactNoVideo: compact,
    groupPhotos,
    showTalking,
    highlightActiveSpeaker: highlightActive,
    speakingOutline,
    reserveCaptions,
  } = useSettings();
  const { state, entries, hidePhotos, chosen, select, main, sidebar, expanded, featured, togglePin } = view;
  const mirrorOwn = useMirrorOwnVideo();
  const stageRef = React.useRef<HTMLDivElement>(null);
  const stageSize = useElementSize(stageRef);
  const [videoRatios, setVideoRatios] = React.useState<Record<number, number>>({});
  const before = React.useRef('');
  React.useEffect(() => {
    if (!expanded) before.current = chosen;
    else stageRef.current?.focus({ preventScroll: true });
  }, [chosen, expanded?.key]);
  const restore = () => {
    const previous = before.current;
    before.current = '';
    select(
      previous !== chosen && (previous === 'grid' || entries.some((e) => e.key === previous)) ? previous : 'shares',
    );
  };
  const captions = surface !== 'pip' && state.captionsOn;
  const [captionHeight, setCaptionHeight] = React.useState(0);

  const stacked = sidebar.length > 0 && stageSize.width < 640;
  const ratioOf = (entry: StageEntry) =>
    entry.kind === 'video' ? (videoRatios[entry.tile.tileId] ?? DEFAULT_VIDEO_ASPECT_RATIO) : PARTICIPANT_ASPECT_RATIO;
  const stripSize = stripTileSize(
    sidebar.map((entry) => (stacked ? ratioOf(entry) : 1 / ratioOf(entry))),
    stacked ? stageSize.width : stageSize.height,
    Math.max(
      1,
      Math.floor(
        stacked
          ? Math.min(compact ? 120 : 160, stageSize.height * 0.25)
          : Math.min(compact ? 200 : 280, stageSize.width * 0.24),
      ) - 12,
    ),
    TILE_GAP,
  );
  const stripHeight = stacked ? stripSize + 12 : 0;
  const sidebarWidth = sidebar.length ? stripSize + 12 : 0;
  const mainWidth = Math.max(0, stageSize.width - (sidebar.length && !stacked ? sidebarWidth + TILE_GAP : 0));
  const mainHeight = Math.max(0, stageSize.height - (stacked ? stripHeight + TILE_GAP : 0));
  const large = !!expanded || (chosen !== 'grid' && featured.length > 0);
  const groups = groupParticipants(main, state.raisedHands, groupPhotos);
  const { rects, slot } = captionGrid(
    groups.map((group) => ratioOf(group[0])),
    Math.max(1, mainWidth - 1),
    Math.max(1, mainHeight - 1),
    TILE_GAP,
    large || surface === 'pip' ? 0 : MIN_PARTICIPANT_TILE_HEIGHT,
    large ? Infinity : MAX_PARTICIPANT_TILE_HEIGHT,
    captions && reserveCaptions,
    captionHeight,
  );
  const gridHeight = Math.max(0, ...rects.map((rect) => rect.y + rect.height));
  const scrolls = gridHeight > mainHeight;
  const sidebarSize = (entry: StageEntry) =>
    stacked
      ? { width: Math.floor(stripSize * ratioOf(entry)), height: stripSize }
      : { width: stripSize, height: Math.floor(stripSize / ratioOf(entry)) };
  const displayHeight = Math.max(
    0,
    ...rects.map((rect) => rect.height),
    ...sidebar.map((entry) => sidebarSize(entry).height),
  );

  // Only download as much resolution as the tiles show.
  const source = surface === 'pip' ? 'pip' : 'stage';
  React.useEffect(() => {
    call.setVideoDisplayHeight(entries.length ? displayHeight : 0, source);
  }, [call, entries.length, displayHeight, source]);
  // Hidden (the window collapsed to its bar): ask for the smallest video layer.
  React.useEffect(() => () => call.setVideoDisplayHeight(0, source), [call, source]);

  const isLocal = (entry: StageEntry) =>
    entry.attendeeId ? entry.attendeeId === state.localAttendeeId : entry.userId === state.localUserId;
  const isMuted = (entry: StageEntry) => {
    if (isLocal(entry)) return state.muted;
    return Boolean(entry.attendeeId && state.mutedAttendees.has(entry.attendeeId));
  };
  const isSpeaking = (entry: StageEntry) =>
    entry.attendeeId
      ? state.speakingAttendees.has(entry.attendeeId)
      : Boolean(entry.userId && state.speaking.has(entry.userId));
  const isActiveSpeaker = (entry: StageEntry) =>
    entry.attendeeId
      ? entry.attendeeId === state.activeSpeaker
      : state.attendees.some(
          (attendee) => attendee.attendeeId === state.activeSpeaker && attendee.userId === entry.userId,
        );
  const canMuteOthers = canMute(state.localUserId);
  const renderTile: TileRenderer = (entry, width, height) => (
    <StageTile
      key={entry.key}
      entry={entry}
      width={width}
      height={height}
      speaking={isSpeaking(entry)}
      activeSpeaker={highlightActive && isActiveSpeaker(entry)}
      muted={isMuted(entry)}
      sticker={entry.attendeeId ? state.stickers.get(entry.attendeeId) : undefined}
      isYou={isLocal(entry)}
      canMute={isLocal(entry) ? !state.micHint : canMuteOthers}
      mirrorOwn={mirrorOwn}
      outline={speakingOutline}
      expanded={entry.key === expanded?.key}
      canDraw={surface !== 'pip' && (entry.key === expanded?.key || chosen === 'shares')}
      videoRatio={ratioOf(entry)}
      onToggleExpanded={() => {
        if (chosen === entry.key) return restore();
        before.current = chosen;
        select(entry.key);
      }}
      onRatio={(ratio) => {
        if (entry.kind !== 'video' || videoRatios[entry.tile.tileId] === ratio) return;
        setVideoRatios((current) => ({ ...current, [entry.tile.tileId]: ratio }));
      }}
      onTogglePin={togglePin}
    />
  );

  return (
    <div
      className={`sbh-stage sbh-stage--${stacked ? 'stacked' : participantSide}`}
      ref={stageRef}
      tabIndex={-1}
      style={{ gap: TILE_GAP }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.stopPropagation();
          restore();
        }
      }}
    >
      {state.status === 'joining' && <Connecting />}
      {showTalking && hidePhotos && state.status === 'connected' && (
        <div className="sbh-hidden-speakers">
          {hiddenAttendees(entries, callAttendees(state)).map(({ attendeeId, userId }) => {
            const muted = attendeeId === state.localAttendeeId ? state.muted : state.mutedAttendees.has(attendeeId);
            return (
              <HiddenSpeaker
                key={attendeeId}
                userId={userId}
                speaking={!muted && state.speakingAttendees.has(attendeeId)}
              />
            );
          })}
        </div>
      )}
      {(main.length > 0 || captions) && (
        <div
          className={`sbh-main-grid${expanded ? ' sbh-expanded-share' : ''}${scrolls ? ' sbh-main-grid--scroll' : ''}`}
        >
          {captions && (
            <Captions
              onHeight={setCaptionHeight}
              slot={slot ? { left: slot.x, bottom: 0, maxHeight: slot.maxHeight, width: slot.width } : { bottom: 8 }}
            />
          )}
          {rects.map(({ x, y, width, height }, index) => {
            const group = groups[index];
            const size = Math.max(1, Math.floor((Math.min(width, height) - 6) / 2));
            return (
              <div
                className="sbh-grid-cell"
                key={group[0].key}
                style={{ left: x, '--sbh-row-top': `${y}px`, width, height } as React.CSSProperties}
              >
                {group.length === 1 ? (
                  renderTile(group[0], width, height)
                ) : (
                  <div className="sbh-photo-group">{group.map((entry) => renderTile(entry, size, size))}</div>
                )}
              </div>
            );
          })}
          {/* Room to scroll the last row out from behind the controls. */}
          {scrolls && <div className="sbh-grid-end" style={{ top: gridHeight }} />}
        </div>
      )}
      {scrolls && <div className="sbh-stage-fade" aria-hidden="true" />}
      {sidebar.length > 0 && (
        <aside
          className={stacked ? 'sbh-participant-strip sbh-participant-strip--horizontal' : 'sbh-participant-strip'}
          aria-label="Participants and other screen shares"
          style={stacked ? { height: stripHeight } : { width: sidebarWidth }}
        >
          {sidebar.map((entry) => {
            const { width, height } = sidebarSize(entry);
            return renderTile(entry, width, height);
          })}
        </aside>
      )}
    </div>
  );
}
