import { knownWorkspaces } from '../../app/workspaces.ts';
import { memberName, type State } from './message.ts';
import { fields, type Entity } from './rules.ts';
import { Icon } from './ui.tsx';

type Entry = { id: string; name: string };
export type Directory = (field: Entity) => Entry[];

export function directory(state: State): Directory {
  const cache = new Map<Entity, Entry[]>();
  return (field) => {
    const existing = cache.get(field);
    if (existing) return existing;
    const entries: Entry[] = [];
    if (field === 'workspace') entries.push(...knownWorkspaces());
    else {
      const source = (field === 'channel' ? state.channels : state.members) ?? {};
      const ids = new Set([...Object.keys(Object.getPrototypeOf(source) ?? {}), ...Object.keys(source)]);
      for (const id of ids) {
        if (field === 'sender') {
          const member = state.members?.[id];
          if (member && /^[UW]/.test(id)) entries.push({ id, name: memberName(member) || id });
        } else {
          const channel = state.channels?.[id];
          if (!channel || !/^[CDG]/.test(id)) continue;
          const peer = channel.is_im && typeof channel.user === 'string' && memberName(state.members?.[channel.user]);
          entries.push({ id, name: (peer && 'DM with ' + peer) || (channel.name && '#' + channel.name) || id });
        }
      }
    }
    cache.set(field, entries);
    return entries;
  };
}

export function Picker({
  field,
  value,
  change,
  lookup,
  multiple = false,
}: {
  field: Entity;
  value: string;
  change: (value: string) => void;
  lookup: Directory;
  multiple?: boolean;
}) {
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const ids = value ? value.split(',') : [];
  const entries = open || ids.length ? lookup(field) : [];
  const matches = React.useMemo(() => {
    if (!open) return [];
    const term = query.trim().toLowerCase().replace(/^[@#]/, '');
    const results = [];
    for (const item of entries) {
      if (item.name.toLowerCase().includes(term) || item.id.toLowerCase().includes(term)) results.push(item);
      if (results.length === 8) break;
    }
    const id = term.toUpperCase();
    if (/^[A-Z][A-Z0-9]+$/.test(id) && !results.some((item) => item.id === id))
      results.push({ id, name: 'Use Slack ID' });
    return results;
  }, [entries, open, query]);
  function select(id: string) {
    change(multiple ? [...new Set([...ids, id])].join(',') : id);
    setOpen(false);
    setQuery('');
  }
  return (
    <div
      className="nr-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className="nr-picker-field">
        {ids.map((id) => {
          const name = entries.find((v) => v.id === id)?.name || id;
          return (
            <button
              type="button"
              className="c-button-unstyled nr-token"
              key={id}
              title={'Remove ' + name}
              onClick={() => change(ids.filter((v) => v !== id).join(','))}
            >
              {name}
              <Icon name="close" size={12} />
            </button>
          );
        })}
        {(!ids.length || multiple) && (
          <input
            aria-label={fields[field]}
            autoComplete="off"
            placeholder={ids.length ? 'Add another' : 'Search or paste an ID'}
            value={query}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && open) {
                e.stopPropagation();
                setOpen(false);
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                if (open && matches.length) select(matches[0].id);
              }
              if (e.key === 'Backspace' && !query && ids.length) change(ids.slice(0, -1).join(','));
            }}
          />
        )}
      </div>
      {open && (
        <div className="nr-menu" role="listbox">
          {matches.map((item) => (
            <button
              type="button"
              role="option"
              className="c-button-unstyled nr-option"
              key={item.id}
              onClick={() => select(item.id)}
            >
              <span>{item.name}</span>
              <small>{item.id}</small>
            </button>
          ))}
          {!matches.length && <div className="nr-menu-empty">Nothing found. Paste a Slack ID instead.</div>}
        </div>
      )}
    </div>
  );
}
