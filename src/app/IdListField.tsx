import { channelOf, entryOptions, isId, parseIds, senderOf, takeIds, type Entry, type Kind } from './idList.ts';
import { getCachedChannel } from './slack/channels.ts';
import { membersReady, type MembersAPI } from './slack/members.ts';
import { dispatchThunk, getRawState } from './slack/redux.ts';

let members: MembersAPI | undefined;
void membersReady.then((api) => {
  members = api;
});

export const ID_LIST_CSS = `
.slick-settings__card:has(.slick-id-list__popup) {
  overflow: visible;
}
.slick-id-list {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 5px 8px;
  border: 1px solid var(--dt_color-otl-sec);
  border-radius: 8px;
  cursor: text;
}
.slick-id-list:focus-within {
  border-color: var(--dt_color-otl-hgl-1, #1264a3);
  box-shadow: 0 0 0 1px var(--dt_color-otl-hgl-1, #1264a3);
}
.slick-id-list__input {
  flex: 1 1 140px;
  min-width: 0;
  height: 24px;
  padding: 0 4px;
  border: 0;
  outline: 0;
  color: inherit;
  background: none;
  font: inherit;
}
.slick-id-list__input::placeholder {
  color: var(--dt_color-content-ter);
}
.slick-id-list__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 24px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--dt_color-surf-ter, rgba(127, 127, 127, 0.2));
  cursor: default;
}
.slick-id-list__name {
  overflow: hidden;
  font-weight: 700;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.slick-id-list__detail {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--dt_color-content-sec);
}
.slick-id-list__image {
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 4px;
}
.slick-id-list__chip .slick-id-list__image {
  width: 16px;
  height: 16px;
}
.slick-id-list__remove {
  flex: none;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  color: var(--dt_color-content-sec);
  background: none;
  font-size: 16px;
  line-height: 18px;
  cursor: pointer;
}
.slick-id-list__remove:hover {
  color: var(--dt_color-content-pry);
  background: rgba(127, 127, 127, 0.25);
}
.slick-id-list__popup {
  position: absolute;
  z-index: 10;
  left: -1px;
  right: -1px;
  max-height: 232px;
  overflow-y: auto;
  padding: 6px 0;
  border: 1px solid var(--dt_color-otl-ter);
  border-radius: 8px;
  background: rgb(var(--sk_primary_background, 255, 255, 255));
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
  cursor: default;
}
.slick-id-list__popup--above {
  bottom: calc(100% + 6px);
}
.slick-id-list__popup--below {
  top: calc(100% + 6px);
}
.slick-id-list__option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  cursor: pointer;
}
.slick-id-list__option[aria-selected='true'] {
  color: var(--dt_color-constants-white, #fff);
  background: var(--dt_color-base-inv-hgl-1, #1264a3);
}
.slick-id-list__option[aria-selected='true'] .slick-id-list__detail {
  color: inherit;
}
`;

const LABELS: Record<Kind, { sigil: RegExp; placeholder: string; empty: string }> = {
  senders: { sigil: /^@/, placeholder: 'Search for a person or app', empty: 'No people or apps found' },
  channels: { sigil: /^#/, placeholder: 'Search for a channel', empty: 'No channels found' },
};

async function searchSlack(
  kind: Kind,
  query: string,
  onResults: (results: unknown, done: boolean) => void,
): Promise<void> {
  const thunk = kind === 'senders' ? 'autocompleteMembers' : 'autocompleteChannels';
  const results = await dispatchThunk<unknown[] & { promise?: Promise<unknown> }>(thunk, {
    enableBroadcastKeywords: false,
    enableUserGroups: false,
    query,
    limit: 20,
    searcherKey: `slick-settings-${kind}`,
  });
  onResults(results, !results?.promise);
  // Slack answers from its cache first, then again once the server has replied.
  if (results?.promise) onResults(await results.promise, true);
}

function SenderChip({ id, onRemove }: { id: string; onRemove: () => void }) {
  // Fixed for the chip's lifetime, so the hook order can't change when members load.
  const [useMember] = React.useState(() => members?.useMember ?? (() => undefined));
  const sender = senderOf(useMember(/^[UW]/.test(id) && isId('senders', id) ? id : ''));
  return (
    <Chip id={id} name={sender?.name ?? getRawState()?.bots?.[id]?.name} image={sender?.image} onRemove={onRemove} />
  );
}

function ChannelChip({ id, onRemove }: { id: string; onRemove: () => void }) {
  const [, refresh] = React.useReducer((count: number) => count + 1, 0);
  const name = channelOf(getCachedChannel(id))?.name;
  React.useEffect(() => {
    if (name || !isId('channels', id)) return;
    let cancelled = false;
    dispatchThunk('ensureChannelsArePresent', { channelIds: [id], reason: 'slick' })
      .then(() => {
        if (!cancelled) refresh();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, name]);
  return <Chip id={id} name={name} onRemove={onRemove} />;
}

function Chip({ id, name = id, image, onRemove }: { id: string; name?: string; image?: string; onRemove: () => void }) {
  return (
    <span className="slick-id-list__chip" title={id}>
      {image && <img className="slick-id-list__image" src={image} alt="" />}
      <span className="slick-id-list__name">{name}</span>
      <button type="button" className="slick-id-list__remove" aria-label={`Remove ${name}`} onClick={onRemove}>
        ×
      </button>
    </span>
  );
}

export function IdListField({
  id,
  kind,
  value,
  save,
}: {
  id: string;
  kind: Kind;
  value: string;
  save: (value: string) => void;
}) {
  const labels = LABELS[kind];
  const EntryChip = kind === 'senders' ? SenderChip : ChannelChip;
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [found, setFound] = React.useState<{ query: string; results: unknown; done: boolean } | null>(null);
  const [active, setActive] = React.useState(0);
  const [below, setBelow] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLInputElement>(null);

  const ids = parseIds(value);
  const search = query.trim().replace(labels.sigil, '');

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchSlack(kind, search, (results, done) => {
        if (!cancelled) setFound({ query: search, results, done });
      }).catch((error) => {
        console.error('[slick] could not search Slack:', error);
        if (!cancelled) setFound({ query: search, results: [], done: true });
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, kind, search]);

  React.useLayoutEffect(() => {
    if (!open || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    setBelow(rect.top < 330 && window.innerHeight - rect.bottom > rect.top);
  }, [open]);

  const options = entryOptions(kind, search, found, ids);
  const current = Math.min(active, options.length - 1);

  React.useEffect(() => {
    if (open) box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [open, current]);

  const add = (added: string[]) => save([...new Set([...ids, ...added])].join(', '));
  const remove = (removed: string) => save(ids.filter((other) => other !== removed).join(', '));
  const choose = (entry: Entry) => {
    add([entry.id]);
    setQuery('');
    setActive(0);
    input.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Backspace' && !query && ids.length) return remove(ids[ids.length - 1]);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (open && options.length)
        setActive((current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      return;
    }
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Enter' || (event.key === 'Tab' && search)) {
      if (event.key === 'Enter' || options[current]) event.preventDefault();
      if (options[current]) choose(options[current]);
    }
  };

  return (
    <div
      ref={box}
      className="slick-id-list"
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        input.current?.focus();
      }}
    >
      {ids.map((chosen) => (
        <EntryChip key={chosen} id={chosen} onRemove={() => remove(chosen)} />
      ))}
      <input
        ref={input}
        id={id}
        className="slick-id-list__input"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        aria-activedescendant={open && options.length ? `${id}-option-${current}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={ids.length ? '' : labels.placeholder}
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          const { ids: added, rest } = takeIds(kind, event.currentTarget.value);
          if (added.length) add(added);
          setQuery(rest);
          setActive(0);
          setOpen(true);
        }}
      />
      {open && (
        <div
          id={`${id}-options`}
          className={`slick-id-list__popup slick-id-list__popup--${below ? 'below' : 'above'}`}
          role="listbox"
          // Keeps focus in the input, so a click lands before blur closes the list.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((entry, index) => (
            <div
              key={entry.id}
              id={`${id}-option-${index}`}
              className="slick-id-list__option"
              role="option"
              aria-selected={index === current}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(entry)}
            >
              {entry.image && <img className="slick-id-list__image" src={entry.image} alt="" />}
              <span className="slick-id-list__name">{entry.name}</span>
              {entry.detail && <span className="slick-id-list__detail">{entry.detail}</span>}
            </div>
          ))}
          {!options.length && (
            <div className="slick-id-list__option" role="status">
              <span className="slick-id-list__detail">
                {found?.done && found.query === search ? labels.empty : 'Searching…'}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
