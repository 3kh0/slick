import type { SlickAPI } from '$slick';
import type { Notice, Person } from './mentions.ts';

type Props = {
  api: SlickAPI;
  notice: Notice;
  expandMissing: boolean;
  expandAway: boolean;
  dismiss: () => void;
  invite: (people: Person[]) => void;
  notify: () => void;
};

function backAt(until?: number) {
  if (!until) return 'No return time set';
  const date = new Date(until * 1000);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day =
    date.toDateString() === new Date().toDateString()
      ? 'today'
      : date.toDateString() === tomorrow.toDateString()
        ? 'tomorrow'
        : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return 'Back ' + day + ' at ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function Profile({ api, person }: { api: SlickAPI; person: Person }) {
  const { Avatar } = api.elements;
  return (
    <button
      className="bm-profile"
      onClick={() => void api.redux.dispatchThunk('showMemberProfile', { memberId: person.id })}
    >
      <Avatar userId={person.id} size={26} isInteractive={false} showCard={false} />
      <span>{person.name}</span>
    </button>
  );
}

function Section({ api, notice, invite, notify, away }: Props & { away: boolean }) {
  const { Blocks } = api.elements;
  const [all, setAll] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const people = away ? notice.away : notice.missing;
  const limit = away ? 2 : 3;
  const expanded = all && people.length > limit;
  const search = expanded && people.length > 3;
  const filter = search ? query.trim().toLowerCase() : '';
  const visible = expanded ? people.filter((p) => p.name.toLowerCase().includes(filter)) : people.slice(0, limit);
  const channel = api.channels.getCachedChannel(notice.channel);
  const canInvite = !away && notice.native?.invite;
  const canNotify =
    !away &&
    notice.native?.notify &&
    !notice.notified &&
    !notice.added &&
    channel?.is_private === false &&
    !channel.is_group;
  return (
    <div className="bm-section">
      {search && (
        <input
          type="search"
          aria-label={away ? 'Search out of office' : 'Search not in channel'}
          placeholder="Search by name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className={expanded ? 'bm-scroll' : undefined}>
        {visible.map((person) => (
          <div key={person.id} className="bm-person">
            <div className="bm-row">
              <Profile api={api} person={person} />
              {away && <span className="bm-muted">{backAt(person.until)}</span>}
              {canInvite && (
                <button
                  className="bm-button bm-add"
                  disabled={notice.busy}
                  aria-label={'Add ' + person.name + ' to channel'}
                  onClick={() => invite([person])}
                >
                  ＋ Add
                </button>
              )}
            </div>
            {away && person.reply && (
              <div className="bm-reply">
                {typeof person.reply === 'string' ? (
                  person.reply
                ) : (
                  <Blocks msg={{ channel: notice.channel, blocks: person.reply }} />
                )}
              </div>
            )}
          </div>
        ))}
        {!visible.length && !!people.length && <div className="bm-muted">No matching people</div>}
      </div>
      {!away && !!notice.added && <div className="bm-muted">{notice.added} added to the channel</div>}
      {!away && notice.notified && <div className="bm-muted">Notification requested</div>}
      <div className="bm-actions">
        {!filter && canInvite && people.length > 1 && (
          <button className="bm-button bm-primary" disabled={notice.busy} onClick={() => invite(people)}>
            Add all {people.length}
          </button>
        )}
        {!filter && canNotify && (
          <button className="bm-button" disabled={notice.busy} onClick={notify}>
            Let them know
          </button>
        )}
        {people.length > limit && (
          <button
            className="bm-more"
            aria-expanded={expanded}
            onClick={() => {
              setAll(!expanded);
              setQuery('');
            }}
          >
            {expanded ? 'Show less' : 'View all ' + people.length}
          </button>
        )}
      </div>
    </div>
  );
}

export function Card(props: Props) {
  const { notice, expandMissing, expandAway, dismiss } = props;
  const [missing, setMissing] = React.useState(expandMissing);
  const [away, setAway] = React.useState(expandAway);
  const count = notice.missing.length;
  return (
    <div className="slick-bm" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="bm-header">
        {(count > 0 || !!notice.added) && (
          <button aria-expanded={missing} onClick={() => setMissing(!missing)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="9" cy="7" r="3.5" />
              <path d="M2 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 4a3.5 3.5 0 0 1 0 6.5M18 14q4 1 4 6" />
            </svg>
            {count ? count + ' not in channel' : notice.added + ' added to channel'}
          </button>
        )}
        {notice.away.length > 0 && (
          <button aria-expanded={away} onClick={() => setAway(!away)}>
            <svg className="bm-clock" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 6v6l4 2.5" />
            </svg>
            {notice.away.length} out of office
          </button>
        )}
        <span className="bm-muted">Only visible to you</span>
        <button aria-label="Dismiss mention notice" className="bm-close" onClick={dismiss}>
          ×
        </button>
      </div>
      {missing && (count > 0 || !!notice.added) && <Section {...props} away={false} />}
      {away && notice.away.length > 0 && <Section {...props} away />}
    </div>
  );
}
