import { stickers } from '../media/stickers.ts';
import type { PendingInvitee } from '../huddleInvite.ts';
import type { CallAttendee } from '../media/mediaSession.ts';
import { callAttendees, memberDisplayName, memberPhotoUrl, memberPronouns } from './callText.ts';
import { CaptionsPage } from './CaptionsPage.tsx';
import { useCallState, useHuddleUi } from './context.ts';
import type { CallDialogs } from './dialogs.ts';
import { ProfileLink } from './ProfileLink.tsx';
import { Icon } from './icons.tsx';
import { PersonAvatar } from './PersonAvatar.tsx';
import { sidebarBoundary, ThreadChat, type SidebarLayout } from './ThreadPane.tsx';

function Person({ attendee: { attendeeId, userId } }: { attendee: CallAttendee }) {
  const { useMember } = useHuddleUi();
  const state = useCallState();
  const member = useMember(userId);
  const name = memberDisplayName(member);
  const pronouns = memberPronouns(member);
  const { call, canMute } = useHuddleUi();
  const [requested, setRequested] = React.useState(false);
  React.useEffect(() => {
    if (!requested) return;
    const timer = setTimeout(() => setRequested(false), 10000);
    return () => clearTimeout(timer);
  }, [requested]);
  const sticker = state.stickers.get(attendeeId);
  const you = attendeeId === state.localAttendeeId;
  const muted = you ? state.muted : state.mutedAttendees.has(attendeeId);
  const speaking = state.speakingAttendees.has(attendeeId) && !muted;
  return (
    <li className={`sbh-person${speaking ? ' sbh-person--speaking' : ''}`}>
      <ProfileLink userId={userId} className="sbh-person-profile" label={`${name}’s profile`}>
        <PersonAvatar userId={userId} name={name} photo={memberPhotoUrl(member)} />
        <span className="sbh-person-name">
          <strong>
            {name}
            {you ? ' (you)' : userId === state.localUserId && ' (you, another device)'}
          </strong>
          {pronouns && <span className="sbh-person-pronouns">{pronouns}</span>}
        </span>
      </ProfileLink>
      <span className="sbh-person-status">
        {sticker && (
          <span
            className="sbh-person-hand"
            role="img"
            aria-label={stickers[sticker].label}
            title={stickers[sticker].label}
          >
            {stickers[sticker].emoji}
          </span>
        )}
        {!you && !muted && canMute(state.localUserId) ? (
          <button
            type="button"
            className="sbh-icon-button"
            disabled={requested}
            title={requested ? 'Mute requested' : 'Mute ' + name}
            aria-label={'Mute ' + name}
            onClick={() => {
              call.requestMute(attendeeId);
              setRequested(true);
            }}
          >
            <Icon name={requested ? 'mic-off' : 'mic'} size={16} />
          </button>
        ) : muted ? (
          <span className="sbh-person-muted" aria-label="Muted" title="Muted">
            <Icon name="mic-off" size={16} />
          </span>
        ) : (
          <span aria-label={speaking ? 'Speaking' : 'Unmuted'}>
            <Icon name="mic" size={16} />
          </span>
        )}
      </span>
    </li>
  );
}

/** Someone invited who hasn't joined yet. */
function Invitee({ invitee: { userId, status } }: { invitee: PendingInvitee }) {
  const { useMember } = useHuddleUi();
  const member = useMember(userId);
  const name = memberDisplayName(member);
  const pronouns = memberPronouns(member);
  return (
    <li className="sbh-person sbh-person--invited">
      <ProfileLink userId={userId} className="sbh-person-profile" label={`${name}’s profile`}>
        <PersonAvatar userId={userId} name={name} photo={memberPhotoUrl(member)} />
        <span className="sbh-person-name">
          <strong>{name}</strong>
          {pronouns && <span className="sbh-person-pronouns">{pronouns}</span>}
        </span>
      </ProfileLink>
      <span className="sbh-person-status sbh-person-invite">
        {status === 'joining-soon' ? 'Joining soon' : 'Invited'}
      </span>
    </li>
  );
}

function MeetingNotes() {
  const { document: doc, showSidebar, useNotesId, getCanvas, createNotes, openNotes } = useHuddleUi();
  const { channelId } = useCallState();
  const id = useNotesId(channelId);
  const [error, setError] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const Canvas = React.useMemo(getCanvas, [getCanvas, id]);
  const Boundary = sidebarBoundary();
  React.useEffect(() => {
    if (!pending || id) return;
    const timeout = setTimeout(() => {
      setPending(false);
      setError('Slack hasn’t returned a canvas yet. Try again.');
    }, 12000);
    return () => clearTimeout(timeout);
  }, [pending, id]);
  const open = async () => {
    setError('');
    try {
      if (id) await openNotes(id);
      else {
        setPending(true);
        await createNotes();
      }
    } catch (err) {
      setPending(false);
      setError((err as Error).message);
    }
  };
  const fallback = (
    <p className="sbh-notes-info">The editor couldn’t load here. Open the canvas in Slack to take notes.</p>
  );
  return (
    <div className="sbh-people" aria-label="Meeting notes" role="region">
      <header className="sbh-sidebar-header">
        <h2>Meeting notes</h2>
        {id && (
          <button
            type="button"
            className="sbh-icon-button sbh-notes-open"
            aria-label="Open meeting notes in Slack"
            title="Open in Slack"
            onClick={() => void open()}
          >
            <Icon name="square-arrow-out-up-right" size={16} />
          </button>
        )}
        <button
          type="button"
          className="sbh-icon-button"
          aria-label="Close meeting notes"
          onClick={() => void showSidebar(null)}
        >
          <Icon name="x" size={18} />
        </button>
      </header>
      {error && (
        <p role="alert" className="sbh-notes-info">
          {error}
        </p>
      )}
      {!id ? (
        <div className="sbh-notes-info">
          <p>This conversation has no meeting notes yet. Create a shared canvas for people in the conversation.</p>
          <button type="button" className="sbh-text-button" disabled={pending} onClick={() => void open()}>
            {pending ? 'Creating…' : 'Create meeting notes'}
          </button>
        </div>
      ) : (
        <div className="sbh-canvas">
          <Boundary fallback={fallback}>
            {Canvas && doc.defaultView ? <Canvas view={doc.defaultView} fileId={id} /> : fallback}
          </Boundary>
        </div>
      )}
    </div>
  );
}

function PeoplePage({ dialogs }: { dialogs: CallDialogs }) {
  const { showSidebar, useInvitees } = useHuddleUi();
  const state = useCallState();
  const people = callAttendees(state).toSorted(
    (a, b) => Number(state.raisedHands.has(b.attendeeId)) - Number(state.raisedHands.has(a.attendeeId)),
  );
  const invitees = useInvitees();
  return (
    <div className="sbh-people" role="region" aria-label="People">
      <header className="sbh-sidebar-header">
        <h2>
          People <span className="sbh-sidebar-count">{people.length}</span>
        </h2>
        <button
          type="button"
          className="sbh-icon-button"
          onClick={() => void showSidebar(null)}
          aria-label="Close people"
          title="Close"
        >
          <Icon name="x" size={18} />
        </button>
      </header>
      <button
        type="button"
        className="sbh-text-button sbh-people-invite"
        disabled={state.status !== 'connected' || !state.roomId}
        onClick={dialogs.invite}
      >
        <Icon name="user-plus" size={16} />
        Add people
      </button>
      <div className="sbh-people-scroll">
        <ul className="sbh-people-list">
          {people.map((attendee) => (
            <Person key={attendee.attendeeId} attendee={attendee} />
          ))}
        </ul>
        {invitees.length > 0 && (
          <>
            <h3 className="sbh-people-heading">Invited</h3>
            <ul className="sbh-people-list" aria-label="Invited">
              {invitees.map((invitee) => (
                <Invitee key={invitee.userId} invitee={invitee} />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

export function Sidebar({ layout, dialogs }: { layout: SidebarLayout; dialogs: CallDialogs }) {
  const { useSidebar } = useHuddleUi();
  const page = useSidebar();
  if (!page) return null;
  return (
    <aside className={`sbh-sidebar${layout.overlay ? ' sbh-sidebar--overlay' : ''}`} aria-label="Huddle sidebar">
      {!layout.overlay && <div className="sbh-sidebar-resize" {...layout.handle} />}
      {page === 'notes' ? (
        <MeetingNotes />
      ) : page === 'chat' ? (
        <ThreadChat />
      ) : page === 'captions' ? (
        <CaptionsPage />
      ) : (
        <PeoplePage dialogs={dialogs} />
      )}
    </aside>
  );
}
