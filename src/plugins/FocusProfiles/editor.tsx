import type { ElementsAPI } from '../../app/api/elements.ts';
import type { Store } from '../../app/store.ts';
import { normalizeEmoji, searchEmoji, type EmojiIndex } from './emoji.ts';
import {
  defaultRuleLevel,
  EMOJI,
  hasRule,
  LEVELS,
  newProfile,
  type FocusState,
  type Level,
  type Profile,
  type Rule,
  type RuleKind,
  type Window,
} from './rules.ts';

export type SectionInfo = { id: string; name: string; emoji: string; count: number };
export type Candidate = { kind: RuleKind; id: string; label: string; detail?: string };

export type EditorContext = {
  store: Store<FocusState>;
  sections: Store<SectionInfo[]>;
  setState(update: (state: FocusState) => FocusState): void;
  candidates(): Candidate[];
  loadEmoji(): Promise<EmojiIndex>;
  elements: ElementsAPI;
};

const KIND_LABEL: Record<RuleKind, string> = {
  section: 'Section',
  channel: 'Channel',
  person: 'Person',
  mpim: 'Group DM',
};
const KIND_ORDER: RuleKind[] = ['section', 'channel', 'person', 'mpim'];
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_RESULTS = 30;

const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function Editor({ ctx, initial }: { ctx: EditorContext; initial?: string }) {
  const state = ctx.store.use();
  const [selected, setSelected] = React.useState<string | undefined>(initial);
  const profile = state.profiles.find((each) => each.id === selected) ?? state.profiles[0];

  const update = (id: string, change: (profile: Profile) => Profile) =>
    ctx.setState((current) => ({
      ...current,
      profiles: current.profiles.map((each) => (each.id === id ? change(each) : each)),
    }));

  const add = () => {
    const created = newProfile(state.profiles.length ? `Profile ${state.profiles.length + 1}` : 'Work');
    ctx.setState((current) => ({ ...current, profiles: [...current.profiles, created] }));
    setSelected(created.id);
  };

  return (
    <div className="slick-focus-editor">
      <div className="slick-focus-tabs" role="tablist" aria-label="Profiles">
        {state.profiles.map((each) => (
          <button
            key={each.id}
            type="button"
            role="tab"
            aria-selected={each.id === profile?.id}
            className="slick-focus-tab"
            onClick={() => setSelected(each.id)}
          >
            <EmojiImage ctx={ctx} name={each.emoji} />
            {each.name}
            {each.id === state.active && <span className="slick-focus-badge">On</span>}
          </button>
        ))}
        <button type="button" className="slick-focus-tab slick-focus-tab--add" onClick={add}>
          + New profile
        </button>
      </div>
      {profile ? (
        <ProfileForm
          key={profile.id}
          ctx={ctx}
          profile={profile}
          active={profile.id === state.active}
          update={(change) => update(profile.id, change)}
          setActive={(on) => ctx.setState((current) => ({ ...current, active: on ? profile.id : null }))}
          remove={() =>
            ctx.setState((current) => ({
              ...current,
              profiles: current.profiles.filter((each) => each.id !== profile.id),
              active: current.active === profile.id ? null : current.active,
            }))
          }
        />
      ) : (
        <p className="slick-focus-hint">
          A profile limits Slack to the channels and people you choose. Make one to get started.
        </p>
      )}
    </div>
  );
}

function ProfileForm({
  ctx,
  profile,
  active,
  update,
  setActive,
  remove,
}: {
  ctx: EditorContext;
  profile: Profile;
  active: boolean;
  update(change: (profile: Profile) => Profile): void;
  setActive(on: boolean): void;
  remove(): void;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const status = profile.status;
  return (
    <div className="slick-focus-form">
      <div className="slick-focus-row">
        <EmojiField
          ctx={ctx}
          label="Icon"
          value={profile.emoji}
          onChange={(emoji) => update((p) => ({ ...p, emoji }))}
        />
        <DraftInput
          className="slick-focus-input slick-focus-name"
          label="Name"
          value={profile.name}
          maxLength={60}
          onCommit={(name) => update((p) => ({ ...p, name: name.trim() || p.name }))}
        />
        <button type="button" className="slick-focus-button-secondary" onClick={() => setActive(!active)}>
          {active ? 'Turn off' : 'Turn on'}
        </button>
      </div>

      <fieldset className="slick-focus-section">
        <legend>What this profile does</legend>
        <label className="slick-focus-choice">
          <input
            type="radio"
            name={`mode-${profile.id}`}
            checked={profile.mode === 'allow'}
            onChange={() => update((p) => ({ ...p, mode: 'allow' }))}
          />
          <span>
            <strong>Allow only</strong> — hide everything except the conversations below
          </span>
        </label>
        <label className="slick-focus-choice">
          <input
            type="radio"
            name={`mode-${profile.id}`}
            checked={profile.mode === 'hide'}
            onChange={() => update((p) => ({ ...p, mode: 'hide' }))}
          />
          <span>
            <strong>Hide</strong> — show everything except the conversations below
          </span>
        </label>
        <div className="slick-focus-grid">
          <LevelSelect
            label="All DMs"
            value={profile.allDms}
            onChange={(allDms) => update((p) => ({ ...p, allDms }))}
          />
          <LevelSelect
            label="All group DMs"
            value={profile.allMpims}
            onChange={(allMpims) => update((p) => ({ ...p, allMpims }))}
          />
        </div>
      </fieldset>

      <fieldset className="slick-focus-section">
        <legend>Conversations</legend>
        <p className="slick-focus-hint">
          Add channels, people, group DMs or whole sidebar sections. A conversation’s own rule beats its section, which
          beats the DM switches above.
        </p>
        <RuleSearch ctx={ctx} profile={profile} update={update} />
        <RuleList profile={profile} update={update} />
      </fieldset>

      <fieldset className="slick-focus-section">
        <legend>Status</legend>
        <label className="slick-focus-check">
          <input
            type="checkbox"
            checked={status.enabled}
            onChange={(event) => {
              const enabled = event.currentTarget.checked;
              update((p) => ({ ...p, status: { ...p.status, enabled } }));
            }}
          />
          Set my status while this profile is on
        </label>
        {status.enabled && (
          <div className="slick-focus-row">
            <EmojiField
              ctx={ctx}
              label="Status emoji"
              value={status.emoji || profile.emoji}
              onChange={(emoji) =>
                update((p) => ({ ...p, status: { ...p.status, emoji: emoji === p.emoji ? '' : emoji } }))
              }
            />
            <DraftInput
              className="slick-focus-input slick-focus-name"
              label="Status text"
              placeholder={profile.name}
              value={status.text}
              maxLength={100}
              onCommit={(text) => update((p) => ({ ...p, status: { ...p.status, text: text.trim() } }))}
            />
          </div>
        )}
        <label className="slick-focus-check">
          <input
            type="checkbox"
            checked={status.dnd}
            onChange={(event) => {
              const dnd = event.currentTarget.checked;
              update((p) => ({ ...p, status: { ...p.status, dnd } }));
            }}
          />
          Pause notifications (Do Not Disturb) while this profile is on
        </label>
        {status.dnd && (
          <p className="slick-focus-hint">Slack’s Do Not Disturb also pauses the conversations this profile allows.</p>
        )}
      </fieldset>

      <fieldset className="slick-focus-section">
        <legend>Schedule</legend>
        <p className="slick-focus-hint">
          Turns this profile on at the start of each window and off at the end. Switching by hand lasts until the next
          start or end. Times use this computer’s time zone.
        </p>
        <ScheduleEditor profile={profile} update={update} />
      </fieldset>

      <div className="slick-focus-row slick-focus-row--end">
        <button
          type="button"
          className="slick-focus-button-danger"
          onClick={() => (confirming ? remove() : setConfirming(true))}
          onBlur={() => setConfirming(false)}
        >
          {confirming ? `Delete ${profile.name}?` : 'Delete profile'}
        </button>
      </div>
    </div>
  );
}

function DraftInput({
  value,
  onCommit,
  label,
  className,
  placeholder,
  maxLength,
}: {
  value: string;
  onCommit(value: string): void;
  label: string;
  className?: string;
  placeholder?: string;
  maxLength?: number;
}) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  return (
    <input
      type="text"
      className={className}
      aria-label={label}
      placeholder={placeholder ?? label}
      value={draft}
      maxLength={maxLength}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

function LevelSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Level | null;
  onChange(value: Level | null): void;
}) {
  return (
    <label className="slick-focus-field">
      <span>{label}</span>
      <select
        className="slick-focus-select"
        value={value ?? ''}
        onChange={(event) => onChange((event.currentTarget.value || null) as Level | null)}
      >
        <option value="">Follow the mode</option>
        {LEVELS.map((level) => (
          <option key={level.value} value={level.value}>
            {level.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function RuleSearch({
  ctx,
  profile,
  update,
}: {
  ctx: EditorContext;
  profile: Profile;
  update(change: (profile: Profile) => Profile): void;
}) {
  const sections = ctx.sections.use();
  const [query, setQuery] = React.useState('');
  const [selected, setSelected] = React.useState(0);
  const results = React.useMemo(() => {
    const terms = normalize(query)
      .trim()
      .split(/\s+/)
      .map((term) => term.replace(/^[#@]+/, ''))
      .filter(Boolean);
    if (!terms.length) return [];
    const pool: Candidate[] = [
      ...sections.map((section) => ({
        kind: 'section' as const,
        id: section.id,
        label: section.name,
        detail: `${section.count} conversations`,
      })),
      ...ctx.candidates(),
    ];
    const matches: { candidate: Candidate; score: number }[] = [];
    for (const candidate of pool) {
      if (hasRule(profile, candidate.kind, candidate.id)) continue;
      const label = normalize(candidate.label);
      const text = `${label} ${normalize(candidate.detail ?? '')}`;
      if (!terms.every((term) => text.includes(term))) continue;
      const full = terms.join(' ');
      const score = label === full ? 0 : label.startsWith(full) ? 1 : label.replace(/^#/, '').startsWith(full) ? 1 : 2;
      matches.push({ candidate, score });
    }
    return matches
      .toSorted(
        (a, b) =>
          a.score - b.score ||
          KIND_ORDER.indexOf(a.candidate.kind) - KIND_ORDER.indexOf(b.candidate.kind) ||
          a.candidate.label.localeCompare(b.candidate.label),
      )
      .slice(0, MAX_RESULTS)
      .map(({ candidate }) => candidate);
  }, [query, sections, profile.rules]);
  const active = Math.min(selected, Math.max(0, results.length - 1));

  const add = (candidate: Candidate) => {
    update((p) => ({
      ...p,
      rules: [
        ...p.rules,
        { kind: candidate.kind, id: candidate.id, label: candidate.label, level: defaultRuleLevel(p.mode) },
      ],
    }));
    setQuery('');
    setSelected(0);
  };

  return (
    <div className="slick-focus-search">
      <input
        type="search"
        className="slick-focus-input"
        placeholder="Add a channel, person, group DM or section"
        aria-label="Add a conversation"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setSelected(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') setSelected((index) => Math.min(index + 1, results.length - 1));
          else if (event.key === 'ArrowUp') setSelected((index) => Math.max(index - 1, 0));
          else if (event.key === 'Enter' && results[active]) add(results[active]);
          else return;
          event.preventDefault();
        }}
      />
      {results.length > 0 && (
        <div className="slick-focus-results" role="listbox">
          {results.map((candidate, index) => (
            <button
              key={`${candidate.kind}:${candidate.id}`}
              type="button"
              role="option"
              aria-selected={index === active}
              className="slick-focus-result"
              onMouseEnter={() => setSelected(index)}
              onClick={() => add(candidate)}
            >
              <span className="slick-focus-result__label">{candidate.label}</span>
              {candidate.detail && <span className="slick-focus-result__detail">{candidate.detail}</span>}
              <span className="slick-focus-kind">{KIND_LABEL[candidate.kind]}</span>
            </button>
          ))}
        </div>
      )}
      {query.trim() && !results.length && <p className="slick-focus-hint">Nothing matches “{query.trim()}”.</p>}
    </div>
  );
}

function RuleList({ profile, update }: { profile: Profile; update(change: (profile: Profile) => Profile): void }) {
  const rules = profile.rules.toSorted(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.label.localeCompare(b.label),
  );
  if (!rules.length)
    return (
      <p className="slick-focus-hint">
        {profile.mode === 'allow'
          ? 'Nothing added yet, so this profile hides every conversation the DM switches don’t cover.'
          : 'Nothing added yet, so this profile hides nothing.'}
      </p>
    );
  const same = (rule: Rule) => (each: Rule) => each.kind === rule.kind && each.id === rule.id;
  return (
    <ul className="slick-focus-rules">
      {rules.map((rule) => (
        <li key={`${rule.kind}:${rule.id}`} className="slick-focus-rule">
          <span className="slick-focus-kind">{KIND_LABEL[rule.kind]}</span>
          <span className="slick-focus-rule__label" title={rule.id}>
            {rule.label}
          </span>
          <select
            className="slick-focus-select"
            aria-label={`What happens to ${rule.label}`}
            value={rule.level}
            onChange={(event) => {
              const level = event.currentTarget.value as Level;
              update((p) => ({ ...p, rules: p.rules.map((each) => (same(rule)(each) ? { ...each, level } : each)) }));
            }}
          >
            {LEVELS.map((level) => (
              <option key={level.value} value={level.value}>
                {level.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="slick-focus-icon-button"
            aria-label={`Remove ${rule.label}`}
            title="Remove"
            onClick={() => update((p) => ({ ...p, rules: p.rules.filter((each) => !same(rule)(each)) }))}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function ScheduleEditor({
  profile,
  update,
}: {
  profile: Profile;
  update(change: (profile: Profile) => Profile): void;
}) {
  const change = (index: number, patch: Partial<Window>) =>
    update((p) => ({ ...p, schedule: p.schedule.map((each, i) => (i === index ? { ...each, ...patch } : each)) }));
  return (
    <div className="slick-focus-schedule">
      {profile.schedule.map((window, index) => (
        <div key={index} className="slick-focus-window">
          <div className="slick-focus-days" role="group" aria-label="Days">
            {DAYS.map((day, value) => (
              <button
                key={value}
                type="button"
                aria-pressed={window.days.includes(value)}
                aria-label={DAY_NAMES[value]}
                title={DAY_NAMES[value]}
                className="slick-focus-day"
                onClick={() =>
                  change(index, {
                    days: window.days.includes(value)
                      ? window.days.filter((each) => each !== value)
                      : [...window.days, value].toSorted((a, b) => a - b),
                  })
                }
              >
                {day}
              </button>
            ))}
          </div>
          <input
            type="time"
            className="slick-focus-input slick-focus-time"
            aria-label="Start"
            value={window.start}
            onChange={(event) => event.currentTarget.value && change(index, { start: event.currentTarget.value })}
          />
          <span aria-hidden="true">–</span>
          <input
            type="time"
            className="slick-focus-input slick-focus-time"
            aria-label="End"
            value={window.end}
            onChange={(event) => event.currentTarget.value && change(index, { end: event.currentTarget.value })}
          />
          <button
            type="button"
            className="slick-focus-icon-button"
            aria-label="Remove this window"
            title="Remove"
            onClick={() => update((p) => ({ ...p, schedule: p.schedule.filter((_, i) => i !== index) }))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="slick-focus-button-secondary"
        onClick={() =>
          update((p) => ({ ...p, schedule: [...p.schedule, { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }] }))
        }
      >
        + Add a time window
      </button>
    </div>
  );
}

function EmojiImage({ ctx, name, index }: { ctx: EditorContext; name: string; index?: EmojiIndex | null }) {
  const url = index?.urls.get(name.replace(/^:|:$/g, '').split('::')[0]);
  if (url) return <img className="slick-focus-emoji slick-focus-emoji--img" src={url} alt="" loading="lazy" />;
  return (
    <span className="slick-focus-emoji" aria-hidden="true">
      <ctx.elements.MrkdwnElement text={name} />
    </span>
  );
}

function EmojiField({
  ctx,
  label,
  value,
  onChange,
}: {
  ctx: EditorContext;
  label: string;
  value: string;
  onChange(value: string): void;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [index, setIndex] = React.useState<EmojiIndex | null>(null);
  const [error, setError] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open || index) return;
    let live = true;
    ctx.loadEmoji().then(
      (loaded) => live && setIndex(loaded),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, [open, index]);

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    document.addEventListener(
      'mousedown',
      (event) => {
        if (!root.current?.contains(event.target as Node)) setOpen(false);
      },
      { capture: true, signal: controller.signal },
    );
    return () => controller.abort();
  }, [open]);

  const results = React.useMemo(() => (index ? searchEmoji(index, query) : []), [index, query]);
  const typed = normalizeEmoji(query);

  const choose = (name: string) => {
    onChange(name);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="slick-focus-emoji-field" ref={root}>
      <button
        type="button"
        className="slick-focus-emoji-button"
        aria-label={`${label}: ${value}. Change`}
        title={value}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <EmojiImage ctx={ctx} name={value} index={index} />
      </button>
      {open && (
        <div className="slick-focus-emoji-popover" role="dialog" aria-label={`Choose ${label.toLowerCase()}`}>
          <input
            type="search"
            className="slick-focus-input"
            placeholder="Search emoji"
            aria-label="Search emoji"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setOpen(false);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const first = results[0];
                if (first) choose(`:${first}:`);
                else if (EMOJI.test(typed)) choose(typed);
              }
            }}
          />
          {error && !index && (
            <p className="slick-focus-hint">Couldn’t load your workspace’s emoji. Type a name instead.</p>
          )}
          {!index && !error && <p className="slick-focus-hint">Loading emoji…</p>}
          <div className="slick-focus-emoji-grid">
            {results.map((name) => (
              <button
                key={name}
                type="button"
                className="slick-focus-emoji-option"
                title={`:${name}:`}
                aria-label={name}
                onClick={() => choose(`:${name}:`)}
              >
                <EmojiImage ctx={ctx} name={`:${name}:`} index={index} />
              </button>
            ))}
          </div>
          {index && !results.length && EMOJI.test(typed) && (
            <button type="button" className="slick-focus-button-secondary" onClick={() => choose(typed)}>
              Use {typed}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
