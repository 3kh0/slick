import {
  buildStageEntries,
  DEFAULT_VIDEO_ASPECT_RATIO,
  fitGrid,
  MAX_PARTICIPANT_TILE_HEIGHT,
  MIN_PARTICIPANT_TILE_HEIGHT,
  PARTICIPANT_ASPECT_RATIO,
  stageSections,
  stripTileSize,
  type StageEntry,
} from '../media/stageLayout.ts';
import { useCallState, useHuddleUi, useMirrorOwnVideo } from './context.ts';
import { Avatar } from './HuddleCard.tsx';
import { Icon } from './icons.tsx';
import { StageTile } from './StageTile.tsx';

const TILE_GAP = 12;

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
      <strong>Connecting…</strong>
      <span>Huddle in {conversationLabel(state.channelId)}</span>
    </div>
  );
}

function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  React.useLayoutEffect(() => {
    const element = ref.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return;
    // Pop-outs must observe outside the main window's resize hold.
    const observer = new view.ResizeObserver(([observed]) => {
      setSize({ width: observed.contentRect.width, height: observed.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

interface TileRenderer {
  (entry: StageEntry, width: number, height: number): React.ReactNode;
}

interface StageProps {
  /** Opens or closes the video-effect editor (the gear on your own tile). */
  onToggleSettings: () => void;
}

export function Stage({ onToggleSettings }: StageProps) {
  const {
    call,
    surface,
    useParticipantSide,
    useCompactNoVideo,
    useHideNonVideo,
    useShowInvitedTiles,
    useHighlightActiveSpeaker,
    useInvitees,
  } = useHuddleUi();
  const participantSide = useParticipantSide();
  const compact = useCompactNoVideo();
  const hideNonVideo = useHideNonVideo();
  const showInvited = useShowInvitedTiles();
  const highlightActive = useHighlightActiveSpeaker();
  const invitees = useInvitees();
  const [expandedKey, setExpandedKey] = React.useState<string | null>(null);
  const [compactKeys, setCompactKeys] = React.useState<string[]>([]);
  const state = useCallState();
  const mirrorOwn = useMirrorOwnVideo();
  const stageRef = React.useRef<HTMLDivElement>(null);
  const stageSize = useElementSize(stageRef);
  // Real stream shapes, learned from each <video> as it loads.
  const [videoRatios, setVideoRatios] = React.useState<Record<number, number>>({});

  // Chime reports you first; Slack's room list shows you last, after the people already there.
  const local = state.localUserId ? { attendeeId: state.localAttendeeId, userId: state.localUserId } : null;
  const entries =
    state.status === 'connected'
      ? buildStageEntries(state.tiles, state.attendees, local, {
          hideNonVideo,
          raisedHands: state.raisedHands,
          invitees: showInvited ? invitees : [],
        })
      : [];
  const { expanded, main, sidebar } = stageSections(entries, expandedKey, compactKeys);
  React.useEffect(() => {
    if (!expanded) setExpandedKey(null);
    else stageRef.current?.focus({ preventScroll: true });
  }, [expanded?.key]);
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
  // Screen shares keep filling the stage so they stay readable; a compacted one is a participant tile.
  const hasShare = main.some(
    (entry) => entry.kind === 'video' && entry.tile.isContent && !compactKeys.includes(entry.key),
  );
  const rects = fitGrid(main.map(ratioOf), mainWidth - 1, mainHeight - 1, TILE_GAP, {
    maxTileHeight: hasShare ? Infinity : MAX_PARTICIPANT_TILE_HEIGHT,
    // Picture in picture is too small to scroll.
    minTileHeight: hasShare || surface === 'pip' ? 0 : MIN_PARTICIPANT_TILE_HEIGHT,
  });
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
  React.useEffect(() => {
    call.setVideoDisplayHeight(entries.length ? displayHeight : 0);
  }, [call, entries.length, displayHeight]);
  // Hidden (the window collapsed to its bar): ask for the smallest video layer.
  React.useEffect(() => () => call.setVideoDisplayHeight(0), [call]);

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
  const renderTile: TileRenderer = (entry, width, height) => (
    <StageTile
      key={entry.key}
      entry={entry}
      width={width}
      height={height}
      speaking={isSpeaking(entry)}
      activeSpeaker={highlightActive && isActiveSpeaker(entry)}
      muted={isMuted(entry)}
      handRaised={Boolean(entry.userId && state.raisedHands.has(entry.userId))}
      isYou={isLocal(entry)}
      mirrorOwn={mirrorOwn}
      expanded={entry.key === expanded?.key}
      compactShare={compactKeys.includes(entry.key)}
      onToggleCompact={() => {
        setExpandedKey(null);
        setCompactKeys((keys) =>
          keys.includes(entry.key) ? keys.filter((key) => key !== entry.key) : [...keys, entry.key],
        );
      }}
      onToggleExpanded={() => setExpandedKey((current) => (current === entry.key ? null : entry.key))}
      onRatio={(ratio) => {
        if (entry.kind !== 'video' || videoRatios[entry.tile.tileId] === ratio) return;
        setVideoRatios((current) => ({ ...current, [entry.tile.tileId]: ratio }));
      }}
      onOpenSettings={onToggleSettings}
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
          setExpandedKey(null);
        }
      }}
    >
      {state.status === 'joining' && <Connecting />}
      {state.status === 'connected' && hideNonVideo && entries.length === 0 && (
        <p className="sbh-stage-status" role="status">
          No cameras or screen shares to show. Camera-off participants are hidden.
        </p>
      )}
      {main.length > 0 && (
        <div
          className={`sbh-main-grid${expanded ? ' sbh-expanded-share' : ''}${scrolls ? ' sbh-main-grid--scroll' : ''}`}
        >
          {rects.map((rect, index) => (
            <div className="sbh-grid-cell" key={main[index].key} style={{ left: rect.x, top: rect.y }}>
              {renderTile(main[index], rect.width, rect.height)}
            </div>
          ))}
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
