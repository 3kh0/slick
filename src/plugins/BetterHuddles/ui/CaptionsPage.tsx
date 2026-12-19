import { captionLines, partialWords } from '../captions.ts';
import {
  eventParts,
  transcriptView,
  type CallEventType,
  type EventEntry,
  type TranscriptLine,
  type TranscriptRow,
} from '../transcript.ts';
import { memberDisplayName, memberPhotoUrl } from './callText.ts';
import { CaptionText } from './CaptionText.tsx';
import { useCallState, useHuddleUi, type SavedTranscript } from './context.ts';
import { Icon, type IconName } from './icons.tsx';
import { PersonAvatar } from './PersonAvatar.tsx';

// Within this far of the bottom, new captions keep the list scrolled down.
const STICK_PX = 48;

const EVENT_ICONS: Record<CallEventType, IconName> = {
  joined: 'log-in',
  left: 'log-out',
  'screen-share-started': 'screen-share',
  'screen-share-stopped': 'screen-share-off',
  'hand-raised': 'hand',
  'hand-lowered': 'hand',
  'captions-started': 'captions',
  'captions-stopped': 'captions',
  'language-changed': 'languages',
  'topic-changed': 'pencil',
  reconnecting: 'wifi-off',
  reconnected: 'wifi-off',
};

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fullTime = (ms: number) =>
  new Date(ms).toLocaleString([], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });

function dayLabel(ms: number): string {
  const day = new Date(ms).toDateString();
  if (day === new Date().toDateString()) return 'Today';
  if (day === new Date(Date.now() - 86_400_000).toDateString()) return 'Yesterday';
  return new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

function Time({ at, className }: { at: number; className: string }) {
  return (
    <time className={className} dateTime={new Date(at).toISOString()} title={fullTime(at)}>
      {clock(at)}
    </time>
  );
}

function lineClass(line: { match: boolean | null }, base: string) {
  if (line.match === true) return `${base} sbh-tx-match`;
  if (line.match === false) return `${base} sbh-tx-context`;
  return base;
}

function Line({ line, query, first }: { line: TranscriptLine; query: string; first: boolean }) {
  return (
    <div className={lineClass(line, 'sbh-tx-line')}>
      {!first && (
        <span className="sbh-tx-gutter">
          <Time at={line.at} className="sbh-tx-gutter-time" />
        </span>
      )}
      <p className="sbh-tx-text">
        <CaptionText words={line.words} query={query} />
      </p>
    </div>
  );
}

type SpeakerRow = Extract<TranscriptRow, { kind: 'speaker' }>;

// Slack's hover card crashes outside its store, so only links inside InSlackScope get it.
let inScope: React.Context<boolean> | undefined;
const InScope = () => (inScope ??= React.createContext(false));

/** A name or photo that opens the person's profile in Slack, like a message's sender. */
export function ProfileLink({
  userId,
  className = '',
  label,
  children,
}: {
  userId: string;
  className?: string;
  label?: string;
  children: React.ReactNode;
}) {
  const { showProfile, getProfileHover } = useHuddleUi();
  const hover = React.useContext(InScope()) ? getProfileHover() : null;
  const link = (
    <button
      type="button"
      className={`sbh-profile-link ${className}`}
      aria-label={label}
      onClick={() => showProfile(userId)}
    >
      {children}
    </button>
  );
  return hover ? <hover.Trigger memberId={userId}>{link}</hover.Trigger> : link;
}

/** Slack's hover cards need its store and window around them. */
function InSlackScope({ children }: { children: React.ReactNode }) {
  const { getProfileHover, document: uiDocument } = useHuddleUi();
  const Scope = getProfileHover()?.Scope;
  if (!Scope) return <>{children}</>;
  const Provider = InScope().Provider;
  return (
    <Scope view={uiDocument.defaultView!}>
      <Provider value>{children}</Provider>
    </Scope>
  );
}

function SpeakerGroupView({ row, query }: GroupProps) {
  const { useMember } = useHuddleUi();
  const member = useMember(row.userId);
  const name = memberDisplayName(member);
  const [first, ...rest] = row.lines;
  return (
    <div className="sbh-tx-group">
      <div className={lineClass(first, 'sbh-tx-line sbh-tx-line--first')}>
        <span className="sbh-tx-gutter">
          <ProfileLink userId={row.userId} label={`${name}’s profile`}>
            <PersonAvatar userId={row.userId} name={name} photo={memberPhotoUrl(member)} />
          </ProfileLink>
        </span>
        <div className="sbh-tx-body">
          <div className="sbh-tx-head">
            <ProfileLink userId={row.userId} className="sbh-tx-name">
              {name}
            </ProfileLink>
            <Time at={first.at} className="sbh-tx-time" />
          </div>
          <p className="sbh-tx-text">
            <CaptionText words={first.words} query={query} />
          </p>
        </div>
      </div>
      {rest.map((line) => (
        <Line key={line.key} line={line} query={query} first={false} />
      ))}
    </div>
  );
}

const sameLine = (a: TranscriptLine, b: TranscriptLine) =>
  a.key === b.key &&
  a.match === b.match &&
  a.words.length === b.words.length &&
  a.words.every((word, index) => word.text === b.words[index].text && word.partial === b.words[index].partial);

type GroupProps = { row: SpeakerRow; query: string };

// Every new caption rebuilds the rows; only groups that changed should re-render.
// Created on first use: plugin modules load before Slack has published its React global.
let SpeakerGroup: React.ComponentType<GroupProps> | null = null;
function speakerGroup(): React.ComponentType<GroupProps> {
  SpeakerGroup ??= React.memo(
    SpeakerGroupView,
    (before, after) =>
      before.query === after.query &&
      before.row.lines.length === after.row.lines.length &&
      before.row.lines.every((line, index) => sameLine(line, after.row.lines[index])),
  );
  return SpeakerGroup;
}

function EventRow({ entry, match, query }: { entry: EventEntry; match: boolean | null; query: string }) {
  const { useMember } = useHuddleUi();
  const member = useMember(entry.userId);
  const { actor, text } = eventParts(entry);
  return (
    <div className={lineClass({ match }, 'sbh-tx-event')}>
      <span className="sbh-tx-gutter">
        <Icon name={EVENT_ICONS[entry.type]} size={14} />
      </span>
      <p className="sbh-tx-text">
        {actor && (
          <>
            <ProfileLink userId={actor} className="sbh-tx-name">
              {memberDisplayName(member)}
            </ProfileLink>{' '}
          </>
        )}
        <CaptionText words={[{ text, partial: false }]} query={query} />
        <Time at={entry.at} className="sbh-tx-time" />
      </p>
    </div>
  );
}

function Row({ row, query }: { row: TranscriptRow; query: string }) {
  switch (row.kind) {
    case 'day':
      return (
        <div className="sbh-tx-day" role="separator">
          <span>{dayLabel(row.at)}</span>
        </div>
      );
    case 'gap':
      return (
        <div className="sbh-tx-gap" aria-hidden="true">
          ⋯
        </div>
      );
    case 'speaker': {
      const Group = speakerGroup();
      return <Group row={row} query={query} />;
    }
    case 'event':
      return <EventRow entry={row.entry} match={row.match} query={query} />;
  }
}

function useStickToBottom(list: React.RefObject<HTMLDivElement | null>, content: unknown) {
  const stuck = React.useRef(true);
  React.useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const toBottom = () => {
      if (stuck.current) element.scrollTop = element.scrollHeight;
    };
    toBottom();
    // Rows can still grow as names and photos arrive.
    const observer = new (element.ownerDocument.defaultView ?? window).ResizeObserver(toBottom);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [list, content]);
  return () => {
    const element = list.current;
    if (element) stuck.current = element.scrollHeight - element.scrollTop - element.clientHeight < STICK_PX;
  };
}

/** Everything said in the huddle, grouped by speaker like Slack's messages, with what happened in between. */
export function CaptionsPage() {
  const { showSidebar, useTranscript, useTranscriptionError, downloadTranscript } = useHuddleUi();
  const state = useCallState();
  const transcript = useTranscript();
  const requestError = useTranscriptionError();
  const [query, setQuery] = React.useState('');
  const [saved, setSaved] = React.useState<SavedTranscript | { error: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const save = async () => {
    setSaving(true);
    setSaved(null);
    try {
      setSaved((await downloadTranscript()) ?? null);
    } catch (error) {
      setSaved({ error: `Couldn’t save the transcript: ${(error as Error).message}` });
    } finally {
      setSaving(false);
    }
  };
  const list = React.useRef<HTMLDivElement>(null);
  const search = React.useRef<HTMLInputElement>(null);
  const entries = transcript && transcript.roomId === state.roomId ? transcript.entries : null;
  const live = React.useMemo(() => captionLines(partialWords(state.captions)), [state.captions]);
  const view = React.useMemo(() => transcriptView(entries ?? [], live, { query }), [entries, live, query]);
  const onScroll = useStickToBottom(list, view);
  const searching = !!query.trim();
  const hasSpeech = !!entries?.some((entry) => entry.kind === 'speech');

  let notice = '';
  if (requestError) notice = `Slack wouldn’t caption this huddle: ${requestError}`;
  else if (state.transcriptionFailure) notice = `Captions stopped: ${state.transcriptionFailure}`;
  else if (!searching && !hasSpeech && !live.length)
    notice = state.transcribing
      ? 'Captions are on. What people say shows up here.'
      : state.transcriptionRequested
        ? 'Starting captions…'
        : 'Captions are off.';

  return (
    <div className="sbh-captions" role="region" aria-label="Captions">
      <header className="sbh-sidebar-header">
        <h2>Captions</h2>
        <span className="sbh-captions-actions">
          <button
            type="button"
            className="sbh-icon-button"
            disabled={!entries?.length || saving}
            onClick={() => void save()}
            aria-label="Download transcript"
            title="Download transcript (.txt)"
          >
            <Icon name="download" size={18} />
          </button>
          <button
            type="button"
            className="sbh-icon-button"
            onClick={() => void showSidebar(null)}
            aria-label="Close captions"
            title="Close"
          >
            <Icon name="x" size={18} />
          </button>
        </span>
      </header>
      <label className="sbh-captions-search">
        <Icon name="search" size={16} />
        <input
          ref={search}
          type="text"
          placeholder="Search captions"
          aria-label="Search captions"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !query) return;
            event.stopPropagation();
            setQuery('');
          }}
        />
        {searching && (
          <span className="sbh-captions-count" aria-live="polite">
            {view.matches === 0 ? 'No matches' : view.matches === 1 ? '1 match' : `${view.matches} matches`}
          </span>
        )}
        {query && (
          <button
            type="button"
            className="sbh-captions-clear"
            aria-label="Clear search"
            title="Clear search"
            onClick={() => {
              setQuery('');
              search.current?.focus();
            }}
          >
            <Icon name="x" size={14} />
          </button>
        )}
      </label>
      {saved && (
        <p className="sbh-captions-saved" role="status">
          {'error' in saved ? (
            saved.error
          ) : (
            <>
              Saved “{saved.name}” to Downloads.
              {saved.show && (
                <button type="button" className="sbh-captions-show" onClick={() => void saved.show?.()}>
                  Show
                </button>
              )}
            </>
          )}
          <button type="button" className="sbh-icon-button" aria-label="Dismiss" onClick={() => setSaved(null)}>
            <Icon name="x" size={14} />
          </button>
        </p>
      )}
      <div className="sbh-captions-list" ref={list} onScroll={onScroll}>
        <InSlackScope>
          {view.rows.map((row) => (
            <Row key={row.key} row={row} query={query} />
          ))}
        </InSlackScope>
        {notice && <p className="sbh-captions-notice">{notice}</p>}
      </div>
    </div>
  );
}
