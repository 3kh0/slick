import type { CallState } from '../huddleCall.ts';
import type { VideoTile } from '../media/mediaSession.ts';
import {
  buildStageEntries,
  prioritizeHands,
  groupParticipants,
  steadyRatio,
  tileIdentity,
  nameTiles,
  waitingEntry,
  keepTileSlots,
  hiddenAttendees,
  captionGrid,
  MAX_PARTICIPANT_TILE_HEIGHT,
  MIN_PARTICIPANT_TILE_HEIGHT,
  stageCells,
  stageSections,
  sharingView,
  stripTileSize,
  tileRatio,
  type StageEntry,
} from '../media/stageLayout.ts';
import { steadySpeakers } from '../steadySpeakers.ts';
import { useCallState, useHuddleUi, useMirrorOwnVideo } from './context.ts';
import { callAttendees, memberDisplayName, memberPhotoUrl, speakerNames, withDropped } from './callText.ts';
import { Captions } from './Captions.tsx';
import { miniChoices } from './featured.ts';
import { Icon } from './icons.tsx';
import { ParticipantStrip, useStripSize } from './ParticipantStrip.tsx';
import { PersonAvatar } from './PersonAvatar.tsx';
import { ProfileLink } from './ProfileLink.tsx';
import { MiniSwitch, useMiniChoice } from './MiniSwitch.tsx';
import { StageTile, SpeakingBars } from './StageTile.tsx';
import type { StageMedia } from './stageMedia.ts';
import { useTileMotion } from './useTileMotion.ts';
import { useHeld } from './useHeld.ts';
import { useElementSize } from './useElementSize.ts';

const TILE_GAP = 12;

function SpeakerGroup({ users, talking }: { users: string[]; talking: boolean }) {
  const { useMember } = useHuddleUi();
  const first = useMember(users[0]);
  const second = useMember(users[1] ?? '');
  const names = [memberDisplayName(first), memberDisplayName(second)];
  const labels = speakerNames(names[0], users.length > 1 ? names[1] : undefined);
  return (
    <div className="sbh-hidden-speakers" data-paused={!talking || undefined}>
      {users.slice(0, 2).map((userId, index) => (
        <ProfileLink key={userId} userId={userId} className="sbh-hidden-speaker" label={`${names[index]}’s profile`}>
          <PersonAvatar userId={userId} name={names[index]} photo={memberPhotoUrl(index ? second : first)} />
        </ProfileLink>
      ))}
      <strong>
        {labels.map((label, index) => (
          <React.Fragment key={users[index]}>
            {index > 0 && ' & '}
            <ProfileLink
              userId={users[index]}
              className="sbh-hidden-speaker-name"
              label={`Open ${names[index]}’s profile`}
            >
              {label}
            </ProfileLink>
          </React.Fragment>
        ))}
        {users.length > 2 && ` +${users.length - 2}`}
      </strong>
      {talking && <SpeakingBars />}
    </div>
  );
}

export function HiddenSpeakers({ view }: { view: ReturnType<typeof useStageView> }) {
  const { showTalking } = useHuddleUi().useSettings();
  const { state, entries, hidePhotos } = view;
  if (!showTalking || !hidePhotos || state.status !== 'connected') return null;
  const hidden = hiddenAttendees(entries, callAttendees(state));
  const active = new Set<string>();
  const unmuted = new Set<string>();
  for (const { attendeeId, userId } of hidden) {
    if (attendeeId === state.localAttendeeId ? state.muted : state.mutedAttendees.has(attendeeId)) continue;
    unmuted.add(userId);
    if (state.speakingAttendees.has(attendeeId)) active.add(userId);
  }
  return <RecentSpeakers active={[...active]} unmuted={unmuted} hidden={hidden} />;
}

function useSteadySpeakers(active: string[]): string[] {
  const { document: uiDocument } = useHuddleUi();
  const [speakers, setSpeakers] = React.useState<string[]>([]);
  const update = React.useRef<ReturnType<typeof steadySpeakers>>(null);
  update.current ??= steadySpeakers();
  React.useEffect(() => {
    const view = uiDocument.defaultView!;
    let timer = 0;
    const run = () => {
      const result = update.current!(active, performance.now());
      setSpeakers((current) => (current.join() === result.speakers.join() ? current : result.speakers));
      if (result.next < Infinity) timer = view.setTimeout(run, Math.ceil(result.next));
    };
    run();
    return () => view.clearTimeout(timer);
  }, [active.join(), uiDocument]);
  return speakers;
}

interface RecentSpeakersProps {
  active: string[];
  unmuted: ReadonlySet<string>;
  hidden: ReturnType<typeof hiddenAttendees>;
}

function RecentSpeakers({ active, unmuted, hidden }: RecentSpeakersProps) {
  const last = React.useRef<string[]>([]);
  const speakers = useSteadySpeakers(active).filter((id) => unmuted.has(id));
  const talking = speakers.length > 0;
  const held = useHeld(talking, 1500);
  React.useEffect(() => {
    if (talking) last.current = speakers;
  }, [speakers, talking]);
  if (!held) return null;
  const users = talking ? speakers : last.current.filter((id) => hidden.some(({ userId }) => userId === id));
  return users.length ? <SpeakerGroup users={users} talking={talking} /> : null;
}

/** The header says "Connecting…"; this is for when that drags on. */
function StillConnecting() {
  const { rejoining } = useCallState();
  const { document: uiDocument } = useHuddleUi();
  const [slow, setSlow] = React.useState(false);
  React.useEffect(() => {
    const view = uiDocument.defaultView!;
    const timer = view.setTimeout(() => setSlow(true), 3000);
    return () => view.clearTimeout(timer);
  }, [uiDocument]);
  return (
    <p className="sbh-still-connecting" role="status">
      {slow && <span>{rejoining ? 'Still rejoining…' : 'Still connecting…'}</span>}
    </p>
  );
}

function orderedKeys(entries: StageEntry[]) {
  return entries.map((entry) => entry.key);
}

interface TileRenderer {
  (entry: StageEntry, width: number, height: number): React.ReactNode;
}

// Kept per call, so cameras don't start over when the stage moves to another window.
let known: { connectedAt: number; ratios: Record<number, number> } | undefined;

/** The shape of each video that has a picture, by Chime tile. */
function useVideoRatios({ tiles, connectedAt }: CallState) {
  const [ratios, setRatios] = React.useState(() => (known?.connectedAt === connectedAt ? known.ratios : {}));
  const media = React.useRef<StageMedia>(null);
  media.current ??= { frames: new Map(), shown: new Set(Object.keys(ratios).map(Number)) };
  const setRatio = (tileId: number, ratio: number) =>
    setRatios((current) => {
      const steady = steadyRatio(current[tileId], ratio);
      return current[tileId] === steady ? current : { ...current, [tileId]: steady };
    });
  React.useEffect(() => {
    // Chime reuses your own camera's id.
    const live = new Set(tiles.map((tile) => tile.tileId));
    const gone = Object.keys(ratios)
      .map(Number)
      .filter((tileId) => !live.has(tileId));
    for (const tileId of gone) media.current!.shown.delete(tileId);
    if (gone.length)
      setRatios((current) => Object.fromEntries(Object.entries(current).filter(([id]) => live.has(+id))));
    else known = { connectedAt, ratios };
  }, [tiles, connectedAt, ratios]);
  return { ratios, setRatio, media: media.current };
}

export function useStageView(stored?: readonly [string, (key: string) => void]) {
  const { call, useSettings, useInvitees, usePeopleInHuddle } = useHuddleUi();
  const { hideNonVideo, showInvitedTiles, gridShares, firstShare, groupPhotos } = useSettings();
  const invitees = useInvitees();
  const state = useCallState();
  const own = React.useState('');
  const [selection, select] = stored ?? own;
  const [stripRevealed, revealStrip] = React.useState(false);
  const local = state.localUserId ? { attendeeId: state.localAttendeeId, userId: state.localUserId } : null;
  const { ratios, setRatio, media } = useVideoRatios(state);
  const hasPicture = (tile: VideoTile) => tile.tileId in ratios;
  const hidePhotos = hideNonVideo && state.tiles.some((tile) => tile.isContent || hasPicture(tile));
  const joining = state.status === 'joining';
  const inHuddle = usePeopleInHuddle();
  // People's devices turn up one by one just after connecting.
  const settling = useHeld(joining, 2000);
  const connected =
    state.status === 'connected'
      ? buildStageEntries(state.tiles, withDropped(state.attendees, state.dropped), local, {
          dropped: state.dropped,
          hasPicture,
          hideNonVideo: hidePhotos,
          raisedHands: state.raisedHands,
          pinnedAttendees: state.pinnedAttendees,
          invitees: showInvitedTiles ? invitees : [],
        })
      : [];
  const present = new Set([state.localUserId, ...[...state.attendees, ...state.dropped].map(({ userId }) => userId)]);
  const waiting = joining
    ? [...inHuddle.filter((userId) => userId !== state.localUserId), ...(state.localUserId ? [state.localUserId] : [])]
    : state.status === 'connected' && settling && !hidePhotos
      ? inHuddle.filter((userId) => !present.has(userId))
      : [];
  const names = React.useRef<ReadonlyMap<string, string>>(new Map());
  const named = nameTiles([...waiting.map(waitingEntry), ...connected], names.current);
  const { entries } = named;
  const chosen = sharingView(
    selection,
    state.tiles.filter((tile) => tile.isContent),
    gridShares,
    firstShare,
    state.pinnedAttendees.size > 0,
  );
  const slots = React.useRef<string[]>([]);
  const ordered = keepTileSlots(
    prioritizeHands(entries, state.raisedHands),
    slots.current,
    state.raisedHands,
    groupPhotos,
  );
  React.useLayoutEffect(() => {
    slots.current = ordered.map(tileIdentity);
    names.current = named.names;
  }, [ordered]);
  const sections = stageSections(ordered, chosen);
  const { expanded, featured } = sections;
  React.useEffect(() => {
    if (stored && (chosen === 'grid' || expanded || featured.length === 1)) return;
    if (!expanded && (!featured.length || (chosen !== 'grid' && chosen !== 'shares'))) select('');
    else if (selection && chosen !== selection) select(chosen);
  }, [selection, chosen, expanded?.key, featured.length]);
  const togglePin = (id: string) => {
    if (!state.pinnedAttendees.has(id) || (expanded?.attendeeId === id && expanded.pinned)) select('');
    call.togglePin(id);
  };
  return {
    ...sections,
    state,
    entries,
    hidePhotos,
    chosen,
    select,
    togglePin,
    stripRevealed,
    revealStrip,
    ratios,
    setRatio,
    media,
  };
}

export function PipStage() {
  const view = useStageView(useMiniChoice());
  const { featured } = view;
  const lone = featured.length === 1 ? featured[0] : null;
  return (
    <>
      <MiniSwitch
        choices={miniChoices(featured)}
        strip={!lone}
        chosen={lone && view.chosen === 'shares' ? lone.key : view.chosen}
        select={view.select}
      />
      <Stage view={view} />
      <HiddenSpeakers view={view} />
    </>
  );
}

export function Stage({ view }: { view: ReturnType<typeof useStageView> }) {
  const { call, surface, useSettings, canMute } = useHuddleUi();
  const {
    participantSide,
    overlayCaptions,
    compactNoVideo: compact,
    groupPhotos,
    squareTiles,
    highlightActiveSpeaker: highlightActive,
    speakingOutline,
  } = useSettings();
  const { state, entries, chosen, select, main, sidebar: others, expanded, featured, togglePin } = view;
  const loneShare = featured.length === 1 && !featured[0].pinned ? featured[0] : undefined;
  const showingLoneShare = !!loneShare && chosen === 'shares';
  const mirrorOwn = useMirrorOwnVideo();
  const stageRef = React.useRef<HTMLDivElement>(null);
  const leavingRef = React.useRef<HTMLDivElement>(null);
  const stageSize = useElementSize(stageRef);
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

  // Beside the stage there's no width left for the video, but a tall window has room underneath.
  const narrow = surface !== 'pip' && stageSize.width < 460 && stageSize.height >= 320;
  const stacked = participantSide === 'bottom' || narrow;
  const cramped =
    others.length > 0 &&
    participantSide !== 'hidden' &&
    surface !== 'pip' &&
    (stacked ? stageSize.height < 320 : stageSize.width < 460 || stageSize.height < 160);
  React.useEffect(() => {
    if (!cramped) view.revealStrip(false);
  }, [cramped, view.stripRevealed]);
  const collapsed = cramped && !view.stripRevealed;
  const sidebar = participantSide === 'hidden' || collapsed ? [] : others;
  const ratioOf = (entry: StageEntry) => tileRatio(entry, view.ratios, squareTiles);
  const side = stacked && sidebar.length ? 'stacked' : participantSide === 'left' ? 'left' : 'right';
  const automatic = stripTileSize(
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
  const {
    size: stripSize,
    handle,
    manualSize,
  } = useStripSize(side, stacked ? stageSize.height : stageSize.width, automatic);
  const stripHeight = stacked && sidebar.length ? stripSize + 12 : 0;
  const sidebarWidth = sidebar.length ? stripSize + 12 : 0;
  const mainWidth = Math.max(0, stageSize.width - (sidebar.length && !stacked ? sidebarWidth + TILE_GAP : 0));
  const mainHeight = Math.max(0, stageSize.height - (stacked && sidebar.length ? stripHeight + TILE_GAP : 0));
  const large = !!expanded || (chosen !== 'grid' && featured.length > 0);
  const groups = groupParticipants(main, state.raisedHands, groupPhotos);
  const { rects, slot } = captionGrid(
    groups.map((group) => (group.length === 2 ? 0.5 : ratioOf(group[0]))),
    Math.max(1, mainWidth - 1),
    Math.max(1, mainHeight - 1),
    TILE_GAP,
    large || surface === 'pip' ? 0 : MIN_PARTICIPANT_TILE_HEIGHT,
    large ? Infinity : MAX_PARTICIPANT_TILE_HEIGHT,
    captions,
    overlayCaptions,
  );
  useTileMotion(
    stageRef,
    leavingRef,
    view.media.frames,
    JSON.stringify([orderedKeys(main), orderedKeys(sidebar), side, rects, stripSize, sidebar.map(ratioOf)]),
    stageSize.width && stageSize.height ? `${stageSize.width}/${stageSize.height}` : '',
    manualSize,
  );
  const gridHeight = Math.max(0, ...rects.map((rect) => rect.y + rect.height));
  const reserved = slot && !overlayCaptions ? slot.height + TILE_GAP : 0;
  const scrolls = gridHeight > mainHeight - reserved;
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
  const canZoom = (entry: StageEntry) =>
    surface !== 'pip' &&
    entry.kind === 'video' &&
    main.includes(entry) &&
    (entry.tile.isContent || entry === expanded || main.length === 1);
  const renderTile: TileRenderer = (entry, width, height) => (
    <StageTile
      key={tileIdentity(entry)}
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
      square={squareTiles}
      expanded={entry.key === expanded?.key || (showingLoneShare && entry === loneShare)}
      canDraw={surface !== 'pip' && (entry.key === expanded?.key || chosen === 'shares')}
      canZoom={canZoom(entry)}
      videoRatio={ratioOf(entry)}
      onToggleExpanded={() => {
        if (entry === loneShare) return select(showingLoneShare ? 'grid' : 'shares');
        if (chosen === entry.key) return restore();
        before.current = chosen;
        select(entry.key);
      }}
      onRatio={view.setRatio}
      media={view.media}
      onTogglePin={togglePin}
    />
  );

  return (
    <div
      className={`sbh-stage sbh-stage--${side}`}
      ref={stageRef}
      tabIndex={-1}
      style={{ gap: TILE_GAP }}
      onClick={(event) => {
        if (surface === 'pip' || !large) return;
        if ((event.target as Element).closest('.sbh-tile, .sbh-cc, .sbh-strip-resize, button')) return;
        select('grid');
      }}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.currentTarget.ownerDocument.fullscreenElement &&
          (expanded || showingLoneShare)
        ) {
          event.stopPropagation();
          if (showingLoneShare) select('grid');
          else restore();
        }
      }}
    >
      <div className="sbh-leaving" ref={leavingRef} aria-hidden="true" />
      {state.status === 'joining' && <StillConnecting />}
      {(main.length > 0 || captions) && (
        <div className="sbh-stage-main">
          {slot && <Captions width={Math.max(1, mainWidth - 1)} height={slot.height} />}
          <div
            className={`sbh-main-grid${scrolls ? ' sbh-main-grid--scroll' : ''}`}
            style={reserved ? { bottom: reserved } : undefined}
          >
            {stageCells(groups, rects).map(({ x, y, width, height, group, alignLeft }) => {
              const size = Math.max(1, Math.floor((height - TILE_GAP) / 2));
              return (
                <div
                  className="sbh-grid-cell"
                  key={tileIdentity(group[0])}
                  style={{ left: x, '--sbh-row-top': `${y}px`, width, height } as React.CSSProperties}
                >
                  {group.length === 1 ? (
                    renderTile(group[0], width, height)
                  ) : (
                    <div
                      className="sbh-photo-group"
                      style={{ gap: TILE_GAP, justifyContent: alignLeft ? 'flex-start' : 'center' }}
                    >
                      {group.map((entry) => renderTile(entry, size, size))}
                    </div>
                  )}
                </div>
              );
            })}
            {/* Room to scroll the last row out from behind the controls. */}
            {scrolls && !reserved && <div className="sbh-grid-end" style={{ top: gridHeight }} />}
          </div>
        </div>
      )}
      {scrolls && !reserved && <div className="sbh-stage-fade" aria-hidden="true" />}
      {collapsed && (
        <button
          type="button"
          className="sbh-restore-strip sbh-header-button"
          title="Show participant strip"
          aria-label="Show participant strip"
          onClick={() => view.revealStrip(true)}
        >
          <Icon name="participant-strip" size={18} />
        </button>
      )}
      {sidebar.length > 0 && (
        <ParticipantStrip stacked={stacked} size={stacked ? stripHeight : sidebarWidth} handle={handle}>
          {sidebar.map((entry) => {
            const { width, height } = sidebarSize(entry);
            return renderTile(entry, width, height);
          })}
        </ParticipantStrip>
      )}
    </div>
  );
}
