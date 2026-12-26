import type { SlickAPI } from '$slick';
import type { Store } from '../../app/store.ts';
import { ShortcutField } from '../../app/ShortcutField.tsx';
import { formatCombo } from '../../shared/shortcut.ts';
import {
  actionNames,
  blockedBy,
  conflict,
  DEFAULT_KEY,
  destinations,
  emptyRule,
  isDM,
  kinds,
  reminders,
  resolveKey,
  validRule,
  type Rule,
} from './rules.ts';
import { slackTime } from './reminders.ts';
import { settings } from './meta.ts';

type Props = { api: SlickAPI; rules: Store<Rule[]>; mac: boolean };
const fields = {
  copy: ['Copy link', 'link'],
  saved: ['Add to Saved', 'bookmark'],
  todo: ['Add to To-dos', 'check-circle'],
  unfollow: ['Unfollow thread', 'notifications-off'],
};
const locations = { any: 'Anywhere', dm: 'Direct messages', channel: 'Channel…' };

function place(api: SlickAPI, value: string) {
  if (value === 'any' || value === 'dm') return locations[value];
  if (value.startsWith('#')) return value;
  const name = api.channels.getCachedChannel(value)?.name;
  return name ? '#' + name : value;
}

function channels(api: SlickAPI) {
  const list = api.redux.getRawState()?.channels;
  const names = new Map<string, string>();
  for (const id in list) {
    const channel = list[id];
    if (channel?.name && !channel.is_archived && !isDM(id, channel)) names.set('#' + channel.name, id);
  }
  return names;
}

function Select<T extends string>({
  label,
  value,
  values,
  change,
}: {
  label: string;
  value: T;
  values: Partial<Record<T, string>>;
  change: (v: T) => void;
}) {
  return (
    <label className="ra-field">
      {label}
      <select value={value} onChange={(e) => change(e.currentTarget.value as T)}>
        {Object.keys(values).map((key) => (
          <option value={key} key={key}>
            {values[key as T]}
          </option>
        ))}
      </select>
    </label>
  );
}

function RuleEditor({
  api,
  mac,
  items,
  index,
  done,
  save,
  busy,
}: Omit<Props, 'rules'> & {
  items: Rule[];
  index: number;
  done: () => void;
  save: (next: Rule[]) => void;
  busy: boolean;
}) {
  const [draft, setDraft] = React.useState(items[index] ?? emptyRule);
  const [recording, setRecording] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [channel, setChannel] = React.useState(() => place(api, draft.where));
  const channelList = React.useId();
  const channelMode = draft.where !== 'any' && draft.where !== 'dm';
  const names = React.useMemo(() => (channelMode ? channels(api) : new Map<string, string>()), [api, channelMode]);
  const update = (changes: Partial<Rule>) => setDraft({ ...draft, ...changes });
  const { SvgIcon, Tooltip } = api.elements;
  const add = index === items.length;
  const reply = draft.kind === 'reply';
  const shadow = blockedBy(items, index, draft, mac, place(api, draft.where));
  const label = (key: string) => formatCombo(resolveKey(key, mac), mac);
  const keys = [...new Set([DEFAULT_KEY, ...items.map((r) => r.key), draft.key].filter(Boolean))];
  const keyChoices = {
    '': 'Normal send',
    ...Object.fromEntries(keys.map((k) => [k, label(k) + (k === DEFAULT_KEY ? ' (default)' : '')])),
    record: 'Record shortcut…',
  };
  const problem = conflict(resolveKey(draft.key, mac), mac);
  const pref = slackTime(api.redux.getRawState()?.userPrefs);
  const time = new Date(2000, 0, 1, 0, pref).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const check = (id: keyof typeof fields) => (
    <label className="ra-check">
      <input
        type="checkbox"
        checked={id === 'saved' || id === 'todo' ? draft.list === id : draft[id]}
        onChange={(e) => {
          const checked = e.currentTarget.checked;
          if (id === 'saved' || id === 'todo') update({ list: checked ? id : 'none', reminder: 'off' });
          else update({ [id]: checked });
        }}
      />
      <SvgIcon name={fields[id][1]} size={17} />
      {fields[id][0]}
    </label>
  );
  return (
    <>
      <div className="ra-header">
        <button className="ra-icon" type="button" aria-label="Back to rules" onClick={done}>
          <SvgIcon name="arrow-left" size={18} />
        </button>
        <strong>{add ? 'Add rule' : `Edit rule ${index + 1}`}</strong>
      </div>
      <section>
        <strong>When I send</strong>
        <div className="ra-grid">
          <Select
            label="Message"
            value={draft.kind}
            values={kinds}
            change={(kind) =>
              update({
                kind,
                ...(kind === 'reply'
                  ? {}
                  : { unfollow: false, navigation: draft.navigation === 'back' ? 'back' : 'stay' }),
              })
            }
          />
          <Select
            label="Where"
            value={channelMode ? 'channel' : draft.where}
            values={locations}
            change={(where) => {
              if (where === 'channel') {
                setChannel('');
                update({ where: '' });
              } else update({ where });
            }}
          />
          {recording ? (
            <div className="ra-field">
              Send with
              <ShortcutField
                recording
                setRecording={setRecording}
                mac={mac}
                Tooltip={Tooltip}
                allowEnter
                shortcut={draft.key}
                title="Record shortcut"
                className="ra-record"
                conflict={(key, event) => conflict(key, mac, event.key)}
                onChange={(key) => update({ key: key ?? '' })}
              />
            </div>
          ) : (
            <Select
              label="Send with"
              value={draft.key}
              values={keyChoices}
              change={(key) => (key === 'record' ? setRecording(true) : update({ key }))}
            />
          )}
        </div>
        {recording && <p>Press a shortcut with a modifier. Escape cancels. Backspace clears.</p>}
        {problem && <p className="ra-warning">{problem}</p>}
        {channelMode && (
          <label className="ra-field ra-channel">
            Channel name or pattern
            <input
              type="text"
              list={channelList}
              placeholder="#support or #help-*"
              value={channel}
              maxLength={100}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setChannel(value);
                const normalized = value.trim().replace(/^#/, '').toLowerCase();
                const name = normalized ? '#' + normalized : '';
                update({ where: names.get(name) ?? name });
              }}
            />
            <datalist id={channelList}>
              {[...names.keys()]
                .filter((name) => name.includes(channel.trim().toLowerCase()))
                .slice(0, 60)
                .map((name) => (
                  <option key={name} value={name} />
                ))}
            </datalist>
          </label>
        )}
      </section>
      <section>
        <strong>On the message I just sent</strong>
        <div className="ra-grid">
          {check('copy')}
          {check('saved')}
          {check('todo')}
        </div>
        <div className="ra-pair">
          <div>
            <strong>Add a reminder</strong>
            <p>
              {draft.reminder === 'text'
                ? 'Dates without a time use your Slack preference. If the timing is unclear, Slack won’t set a reminder.'
                : draft.reminder === 'custom'
                  ? 'Choose a time in Slack after sending.'
                  : draft.reminder === 'off'
                    ? draft.list === 'saved'
                      ? 'Setting a reminder switches from Saved to To-dos.'
                      : 'Setting a reminder adds the message to To-dos.'
                    : 'Slack will remind you about this message.'}
            </p>
          </div>
          <Select
            label="Reminder time"
            values={{ ...reminders, tomorrow: 'Tomorrow at ' + time, monday: 'Monday at ' + time }}
            value={draft.reminder}
            change={(reminder) => update({ reminder, list: reminder === 'off' ? draft.list : 'todo' })}
          />
        </div>
      </section>
      <section>
        <strong>{reply ? 'Thread actions' : 'Navigation'}</strong>
        <div className="ra-pair ra-nav">
          {reply && check('unfollow')}
          <Select
            label="After sending"
            value={draft.navigation}
            values={reply ? destinations : { stay: destinations.stay, back: destinations.back }}
            change={(navigation) => update({ navigation })}
          />
        </div>
        {draft.navigation === 'next' && <p>Oldest unread thread first. Return to the channel when caught up.</p>}
      </section>
      {shadow >= 0 && (
        <p className="ra-warning">Rule {shadow + 1} already covers this. Move this rule above it to let it run.</p>
      )}
      <div className="ra-footer">
        {!add && (
          <button
            type="button"
            className="ra-delete"
            disabled={busy}
            onClick={() => (deleting ? save(items.filter((_, i) => i !== index)) : setDeleting(true))}
          >
            {deleting ? 'Confirm delete' : 'Delete'}
          </button>
        )}
        <button type="button" className="ra-button" onClick={done} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="ra-button ra-primary"
          disabled={!!problem || !validRule(draft) || busy || recording}
          onClick={() => {
            const next = [...items];
            next[index] = draft;
            save(next);
          }}
        >
          {add ? 'Add rule' : 'Save rule'}
        </button>
      </div>
    </>
  );
}

export function Editor({ api, rules, mac }: Props) {
  const items = rules.use();
  const [editing, setEditing] = React.useState<number>();
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [moving, setMoving] = React.useState<number>();
  const [over, setOver] = React.useState<number>();
  const drag = React.useRef<number | undefined>(undefined);
  const { SvgIcon } = api.elements;
  const done = () => {
    setEditing(undefined);
    setError('');
    setMoving(undefined);
  };
  const save = async (next: Rule[]) => {
    if (busy) return;
    const data = JSON.stringify(next);
    if (data.length > settings.rules.maxLength) return setError('Too many rules. Remove a rule before adding another.');
    setBusy(true);
    const ok = await api.settings.set('rules', data).catch(() => false);
    setBusy(false);
    if (ok) done();
    else setError('Couldn’t save your rules. Try again.');
  };
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]);
    void save(next);
  };
  return (
    <div className="slick-reply-actions">
      {editing !== undefined ? (
        <RuleEditor {...{ api, mac, items, index: editing, save, busy, done }} />
      ) : (
        <>
          <div className="ra-header">
            <strong>Rules</strong>
            <button
              type="button"
              className="ra-button ra-primary"
              disabled={busy}
              onClick={() => setEditing(items.length)}
            >
              <SvgIcon name="plus" size={16} />
              Add rule
            </button>
          </div>
          <p>Only the first matching rule runs. Drag a rule or click its handle to move it.</p>
          <div className="ra-rules">
            {items.length === 0 && <p>No rules yet. Slack sends normally.</p>}
            {items.map((rule, i) => {
              const location = place(api, rule.where);
              const shadow = blockedBy(items, i, rule, mac, location);
              const key = resolveKey(rule.key, mac);
              return (
                <div
                  key={i}
                  className="ra-row"
                  data-over={over === i}
                  data-enabled={rule.enabled}
                  onDragOver={(event) => {
                    if (drag.current !== undefined) {
                      event.preventDefault();
                      setOver(i);
                    }
                  }}
                  onDrop={(event) => {
                    if (drag.current !== undefined) {
                      event.preventDefault();
                      move(drag.current, i);
                    }
                    setOver(undefined);
                    drag.current = undefined;
                  }}
                >
                  <button
                    type="button"
                    className="ra-grip ra-icon"
                    aria-label={`Move rule ${i + 1}`}
                    aria-expanded={moving === i}
                    draggable
                    onDragStart={(e) => {
                      drag.current = i;
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(i));
                    }}
                    onDragEnd={() => {
                      drag.current = undefined;
                      setOver(undefined);
                    }}
                    onClick={() => setMoving(moving === i ? undefined : i)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        move(i, i + (e.key === 'ArrowDown' ? 1 : -1));
                      }
                    }}
                  >
                    ⠿
                  </button>
                  <span className="ra-num">{i + 1}</span>
                  <button type="button" className="ra-desc" onClick={() => setEditing(i)}>
                    <span>
                      <strong>{kinds[rule.kind]}</strong> {rule.where === 'any' ? 'anywhere' : `in ${location}`}
                    </span>
                    <span>{actionNames(rule).join(' · ')}</span>
                    {rule.enabled && shadow >= 0 && (
                      <span className="ra-warning">Always skipped by rule {shadow + 1}</span>
                    )}
                    {conflict(key, mac) && <span className="ra-warning">{conflict(key, mac)}</span>}
                  </button>
                  <span className="ra-key">{key ? <kbd>{formatCombo(key, mac)}</kbd> : 'Normal send'}</span>
                  <button
                    type="button"
                    className="ra-switch"
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={`Enable rule ${i + 1}`}
                    disabled={busy}
                    onClick={() => save(items.map((r) => (r === rule ? { ...r, enabled: !r.enabled } : r)))}
                  />
                  <button
                    type="button"
                    aria-label={`Edit rule ${i + 1}`}
                    className="ra-icon"
                    onClick={() => setEditing(i)}
                  >
                    <SvgIcon name="edit" size={16} />
                  </button>
                  {moving === i && (
                    <div className="ra-move">
                      <button className="ra-button" type="button" disabled={!i} onClick={() => move(i, i - 1)}>
                        Move up
                      </button>
                      <button
                        className="ra-button"
                        type="button"
                        disabled={i === items.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        Move down
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      {error && (
        <p className="ra-warning" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
