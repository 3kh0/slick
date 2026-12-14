import { avatarHue, avatarInitials, memberDisplayName, memberPhotoUrl, memberPronouns } from './callText.ts';
import { useCallState, useHuddleUi } from './context.ts';
import type { CallDialogs } from './dialogs.ts';
import { Icon } from './icons.tsx';
import { ThreadChat, type SidebarLayout } from './ThreadPane.tsx';

function PersonAvatar({ userId, name, photo }: { userId: string; name: string; photo: string }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <span
      className="sbh-person-avatar"
      style={{ backgroundColor: `hsl(${avatarHue(userId)} 35% 35%)` }}
      aria-hidden="true"
    >
      {avatarInitials(name)}
      {photo && !failed && <img src={photo} alt="" onError={() => setFailed(true)} />}
    </span>
  );
}

function Person({ userId }: { userId: string }) {
  const { useMember } = useHuddleUi();
  const state = useCallState();
  const member = useMember(userId);
  const name = memberDisplayName(member);
  const pronouns = memberPronouns(member);
  const you = userId === state.localUserId;
  const muted = you ? state.muted : state.mutedUsers.has(userId);
  const speaking = state.speaking.has(userId) && !muted;
  return (
    <li className={`sbh-person${speaking ? ' sbh-person--speaking' : ''}`}>
      <PersonAvatar userId={userId} name={name} photo={memberPhotoUrl(member)} />
      <span className="sbh-person-name">
        <strong>
          {name}
          {you && ' (you)'}
        </strong>
        {pronouns && <span className="sbh-person-pronouns">{pronouns}</span>}
      </span>
      <span className="sbh-person-status">
        {state.raisedHands.has(userId) && (
          <span className="sbh-person-hand" aria-label="Hand raised" title="Hand raised">
            <Icon name="hand" size={16} />
          </span>
        )}
        {muted ? (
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

function PeoplePage({ dialogs }: { dialogs: CallDialogs }) {
  const { showSidebar } = useHuddleUi();
  const state = useCallState();
  const people = state.participants.includes(state.localUserId)
    ? state.participants
    : [...state.participants, state.localUserId].filter(Boolean);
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
      <ul className="sbh-people-list">
        {people.map((userId) => (
          <Person key={userId} userId={userId} />
        ))}
      </ul>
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
      {page === 'chat' ? <ThreadChat /> : <PeoplePage dialogs={dialogs} />}
    </aside>
  );
}
