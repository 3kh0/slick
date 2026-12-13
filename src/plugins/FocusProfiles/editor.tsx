import type { ElementsAPI, SelectOption } from '../../app/api/elements.ts';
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
  type Mode,
  type Profile,
  type Rule,
  type RuleKind,
  type Window,
} from './rules.ts';

export type SectionInfo = { id: string; name: string; emoji: string; detail: string };
export type Candidate = { kind: RuleKind; id: string; label: string; detail?: string };

export type EditorContext = {
  store: Store<FocusState>;
  sections: Store<SectionInfo[]>;
  setState(update: (state: FocusState) => FocusState): void;
  candidates(): Candidate[];
  isPrivate(id: string): boolean;
  loadEmoji(): Promise<EmojiIndex>;
  elements: ElementsAPI;
};

type Update = (change: (profile: Profile) => Profile) => void;

const KIND_LABEL: Record<RuleKind, string> = {
  section: 'Sidebar section',
  channel: 'Channel',
  person: 'Direct message',
  mpim: 'Group DM',
};
const KIND_ORDER: RuleKind[] = ['section', 'channel', 'person', 'mpim'];
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_RESULTS = 30;

const MODES: { value: Mode; label: string }[] = [
  { value: 'allow', label: 'Only what’s listed below' },
  { value: 'hide', label: 'Everything except what’s listed' },
];
const LEVEL_OPTIONS: SelectOption[] = LEVELS.map(({ value, label }) => ({ value, label }));
const DEFAULT = 'default';

const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function Editor({ ctx, initial, flush }: { ctx: EditorContext; initial?: string; flush?: boolean }) {
  const state = ctx.store.use();
  const [selected, setSelected] = React.useState<string | undefined>(initial);
  const profile = state.profiles.find((each) => each.id === selected) ?? state.profiles[0];
  const { Button } = ctx.elements;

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

  if (!profile)
    return (
      <div className={`slick-focus-editor${flush ? ' slick-focus-editor--flush' : ''}`}>
        <div className="slick-focus-empty">
          <div className="slick-focus-empty__title">No focus profiles yet</div>
          <div className="slick-focus-desc">
            A profile hides the channels and people you don’t need right now, and quiets their notifications.
          </div>
          <Button type="primary" size="small" onClick={add}>
            Create a profile
          </Button>
        </div>
      </div>
    );

  return (
    <div className={`slick-focus-editor${flush ? ' slick-focus-editor--flush' : ''}`}>
      <div className="slick-focus-tabs" role="tablist" aria-label="Profiles">
        {state.profiles.map((each) => (
          <button
            key={each.id}
            type="button"
            role="tab"
            aria-selected={each.id === profile.id}
            className="slick-focus-tab"
            onClick={() => setSelected(each.id)}
          >
            <EmojiImage ctx={ctx} name={each.emoji} />
            <span className="slick-focus-tab__name">{each.name}</span>
            {each.id === state.active && <span className="slick-focus-dot" title="On" aria-label="On" />}
          </button>
        ))}
        <button type="button" className="slick-focus-tab slick-focus-tab--add" onClick={add}>
          <ctx.elements.SvgIcon name="plus" size={16} />
          New profile
        </button>
      </div>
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
  update: Update;
  setActive(on: boolean): void;
  remove(): void;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const [picking, setPicking] = React.useState<'icon' | 'status' | null>(null);
  const { Button, BasicSelect } = ctx.elements;
  const status = profile.status;
  const fallback = profile.mode === 'allow' ? 'Hide, unless listed' : 'Show and notify, unless listed';
  const dmOptions: SelectOption[] = [{ value: DEFAULT, label: fallback }, ...LEVEL_OPTIONS];
  const pick = (value: Level | null) => dmOptions.find((option) => option.value === (value ?? DEFAULT));

  return (
    <div className="slick-focus-form">
      <div className="slick-focus-head">
        <EmojiButton
          ctx={ctx}
          label="Icon"
          value={profile.emoji}
          open={picking === 'icon'}
          toggle={() => setPicking(picking === 'icon' ? null : 'icon')}
        />
        <DraftInput
          className="c-input_text slick-focus-name"
          label="Profile name"
          value={profile.name}
          maxLength={60}
          onCommit={(name) => update((p) => ({ ...p, name: name.trim() || p.name }))}
        />
        <label className="slick-focus-onoff">
          <span>{active ? 'On' : 'Off'}</span>
          <Switch checked={active} label={`Turn ${profile.name} on`} onChange={setActive} />
        </label>
      </div>
      {picking === 'icon' && (
        <EmojiPanel
          ctx={ctx}
          label="icon"
          onChoose={(emoji) => {
            update((p) => ({ ...p, emoji }));
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}

      <Section title="Conversations">
        <Row label="Show" description="Which conversations stay in your sidebar, search and notifications.">
          <BasicSelect
            selectId={`slick-focus-mode-${profile.id}`}
            ariaLabel="Show"
            width={260}
            size="small"
            options={MODES}
            selectedOption={MODES.find((mode) => mode.value === profile.mode)}
            onSelectionChange={(option) => update((p) => ({ ...p, mode: option.value as Mode }))}
          />
        </Row>
        <Row label="Direct messages" description="Every DM without its own rule below.">
          <BasicSelect
            selectId={`slick-focus-dms-${profile.id}`}
            ariaLabel="Direct messages"
            width={260}
            size="small"
            options={dmOptions}
            selectedOption={pick(profile.allDms)}
            onSelectionChange={(option) =>
              update((p) => ({ ...p, allDms: option.value === DEFAULT ? null : (option.value as Level) }))
            }
          />
        </Row>
        <Row label="Group DMs" description="Every group DM without its own rule below.">
          <BasicSelect
            selectId={`slick-focus-mpims-${profile.id}`}
            ariaLabel="Group DMs"
            width={260}
            size="small"
            options={dmOptions}
            selectedOption={pick(profile.allMpims)}
            onSelectionChange={(option) =>
              update((p) => ({ ...p, allMpims: option.value === DEFAULT ? null : (option.value as Level) }))
            }
          />
        </Row>
        <div className="slick-focus-block">
          <div className="slick-focus-label">{profile.mode === 'allow' ? 'Allowed' : 'Hidden'}</div>
          <div className="slick-focus-desc">
            Add channels, people, group DMs or whole sidebar sections. A conversation’s own rule beats its section.
          </div>
          <RuleSearch ctx={ctx} profile={profile} update={update} />
          <RuleList ctx={ctx} profile={profile} update={update} />
        </div>
      </Section>

      <Section title="Status">
        <Row
          label="Set a status"
          description="Shown while this profile is on. Your previous status comes back when it turns off."
        >
          <Switch
            checked={status.enabled}
            label="Set a status"
            onChange={(enabled) => update((p) => ({ ...p, status: { ...p.status, enabled } }))}
          />
        </Row>
        {status.enabled && (
          <div className="slick-focus-status">
            <EmojiButton
              ctx={ctx}
              label="Status emoji"
              value={status.emoji || profile.emoji}
              open={picking === 'status'}
              toggle={() => setPicking(picking === 'status' ? null : 'status')}
            />
            <DraftInput
              className="c-input_text slick-focus-name"
              label="Status text"
              placeholder={profile.name}
              value={status.text}
              maxLength={100}
              onCommit={(text) => update((p) => ({ ...p, status: { ...p.status, text: text.trim() } }))}
            />
          </div>
        )}
        {status.enabled && picking === 'status' && (
          <EmojiPanel
            ctx={ctx}
            label="status emoji"
            onChoose={(emoji) => {
              update((p) => ({ ...p, status: { ...p.status, emoji: emoji === p.emoji ? '' : emoji } }));
              setPicking(null);
            }}
            onClose={() => setPicking(null)}
          />
        )}
        <Row
          label="Pause notifications"
          description="Turns on Do Not Disturb, which also pauses the conversations this profile allows."
        >
          <Switch
            checked={status.dnd}
            label="Pause notifications"
            onChange={(dnd) => update((p) => ({ ...p, status: { ...p.status, dnd } }))}
          />
        </Row>
      </Section>

      <Section
        title="Schedule"
        description="Turns this profile on at the start of each window and off at the end, in this computer’s time zone. Switching by hand lasts until the next start or end."
      >
        <ScheduleEditor ctx={ctx} profile={profile} update={update} />
      </Section>

      <div className="slick-focus-footer">
        <Button
          type="danger"
          size="small"
          onClick={() => (confirming ? remove() : setConfirming(true))}
          onBlur={() => setConfirming(false)}
        >
          {confirming ? `Delete ${profile.name}?` : 'Delete profile'}
        </Button>
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="slick-focus-section">
      <h3 className="slick-focus-section__title">{title}</h3>
      {description && <div className="slick-focus-desc">{description}</div>}
      {children}
    </section>
  );
}

function Row({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="slick-focus-row">
      <div className="slick-focus-row__text">
        <div className="slick-focus-label">{label}</div>
        {description && <div className="slick-focus-desc">{description}</div>}
      </div>
      <div className="slick-focus-row__control">{children}</div>
    </div>
  );
}

function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange(checked: boolean): void }) {
  return (
    // Slack's own switch styles, as Slick's settings use them.
    <span className="c-switch c-switch--small">
      <input
        className="c-switch__input"
        type="checkbox"
        role="switch"
        checked={checked}
        aria-label={label}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span className="c-switch__visual" />
    </span>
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

function RuleSearch({ ctx, profile, update }: { ctx: EditorContext; profile: Profile; update: Update }) {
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
        detail: section.detail,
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
      <div className="slick-focus-search__field">
        <ctx.elements.SvgIcon name="search" size={16} />
        <input
          type="text"
          className="c-input_text"
          placeholder="Search channels, people and sections"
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
            else if (event.key === 'Escape' && query) setQuery('');
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      </div>
      {results.length > 0 && (
        <div className="slick-focus-results" role="listbox" aria-label="Matches">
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
              <KindIcon ctx={ctx} kind={candidate.kind} id={candidate.id} />
              <span className="slick-focus-result__label">{candidate.label}</span>
              <span className="slick-focus-result__detail">{candidate.detail || KIND_LABEL[candidate.kind]}</span>
            </button>
          ))}
        </div>
      )}
      {query.trim() && !results.length && <div className="slick-focus-desc">Nothing matches “{query.trim()}”.</div>}
    </div>
  );
}

function KindIcon({ ctx, kind, id }: { ctx: EditorContext; kind: RuleKind; id: string }) {
  if (kind === 'person') return <ctx.elements.Avatar userId={id} size={20} className="slick-focus-avatar" />;
  const name =
    kind === 'section' ? 'section' : kind === 'mpim' ? 'direct-messages' : ctx.isPrivate(id) ? 'lock' : 'channel';
  return (
    <span className="slick-focus-kind" aria-hidden="true">
      <ctx.elements.SvgIcon name={name} size={16} />
    </span>
  );
}

function RuleList({ ctx, profile, update }: { ctx: EditorContext; profile: Profile; update: Update }) {
  const rules = profile.rules.toSorted(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.label.localeCompare(b.label),
  );
  if (!rules.length)
    return (
      <div className="slick-focus-placeholder">
        {profile.mode === 'allow'
          ? 'Nothing listed yet, so everything is hidden apart from what the DM settings above allow.'
          : 'Nothing listed yet, so nothing is hidden.'}
      </div>
    );
  const same = (rule: Rule) => (each: Rule) => each.kind === rule.kind && each.id === rule.id;
  return (
    <ul className="slick-focus-rules">
      {rules.map((rule) => (
        <li key={`${rule.kind}:${rule.id}`} className="slick-focus-rule">
          <KindIcon ctx={ctx} kind={rule.kind} id={rule.id} />
          <span className="slick-focus-rule__text">
            <span className="slick-focus-rule__label" title={rule.label}>
              {rule.label.replace(/^#/, '')}
            </span>
            <span className="slick-focus-rule__kind">{KIND_LABEL[rule.kind]}</span>
          </span>
          <ctx.elements.BasicSelect
            selectId={`slick-focus-rule-${profile.id}-${rule.kind}-${rule.id}`}
            ariaLabel={`What happens to ${rule.label}`}
            width={200}
            size="small"
            options={LEVEL_OPTIONS}
            selectedOption={LEVEL_OPTIONS.find((option) => option.value === rule.level)}
            onSelectionChange={(option) =>
              update((p) => ({
                ...p,
                rules: p.rules.map((each) => (same(rule)(each) ? { ...each, level: option.value as Level } : each)),
              }))
            }
          />
          <IconButton
            ctx={ctx}
            icon="close"
            label={`Remove ${rule.label}`}
            onClick={() => update((p) => ({ ...p, rules: p.rules.filter((each) => !same(rule)(each)) }))}
          />
        </li>
      ))}
    </ul>
  );
}

function IconButton({
  ctx,
  icon,
  label,
  onClick,
}: {
  ctx: EditorContext;
  icon: string;
  label: string;
  onClick(): void;
}) {
  return (
    <button type="button" className="c-button-unstyled slick-focus-icon-button" aria-label={label} onClick={onClick}>
      <ctx.elements.SvgIcon name={icon} size={16} />
    </button>
  );
}

function ScheduleEditor({ ctx, profile, update }: { ctx: EditorContext; profile: Profile; update: Update }) {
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
          <div className="slick-focus-times">
            <input
              type="time"
              className="c-input_text slick-focus-time"
              aria-label="Start"
              value={window.start}
              onChange={(event) => event.currentTarget.value && change(index, { start: event.currentTarget.value })}
            />
            <span className="slick-focus-desc">to</span>
            <input
              type="time"
              className="c-input_text slick-focus-time"
              aria-label="End"
              value={window.end}
              onChange={(event) => event.currentTarget.value && change(index, { end: event.currentTarget.value })}
            />
          </div>
          <IconButton
            ctx={ctx}
            icon="trash"
            label="Remove this window"
            onClick={() => update((p) => ({ ...p, schedule: p.schedule.filter((_, i) => i !== index) }))}
          />
        </div>
      ))}
      <div>
        <ctx.elements.Button
          type="outline"
          size="small"
          onClick={() =>
            update((p) => ({
              ...p,
              schedule: [...p.schedule, { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }],
            }))
          }
        >
          Add a time window
        </ctx.elements.Button>
      </div>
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

function EmojiButton({
  ctx,
  label,
  value,
  open,
  toggle,
}: {
  ctx: EditorContext;
  label: string;
  value: string;
  open: boolean;
  toggle(): void;
}) {
  return (
    <button
      type="button"
      className="c-button-unstyled slick-focus-emoji-button"
      aria-label={`${label}: ${value}. Change`}
      title={`Change ${label.toLowerCase()}`}
      aria-expanded={open}
      onClick={toggle}
    >
      <EmojiImage ctx={ctx} name={value} />
    </button>
  );
}

function EmojiPanel({
  ctx,
  label,
  onChoose,
  onClose,
}: {
  ctx: EditorContext;
  label: string;
  onChoose(value: string): void;
  onClose(): void;
}) {
  const [query, setQuery] = React.useState('');
  const [index, setIndex] = React.useState<EmojiIndex | null>(null);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    ctx.loadEmoji().then(
      (loaded) => live && setIndex(loaded),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, []);

  const results = React.useMemo(() => (index ? searchEmoji(index, query) : []), [index, query]);
  const typed = normalizeEmoji(query);

  return (
    <div className="slick-focus-emoji-panel" role="dialog" aria-label={`Choose ${label}`}>
      <div className="slick-focus-search__field">
        <ctx.elements.SvgIcon name="search" size={16} />
        <input
          type="text"
          className="c-input_text"
          placeholder="Search all emoji"
          aria-label="Search emoji"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              onClose();
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const first = results[0];
              if (first) onChoose(`:${first}:`);
              else if (EMOJI.test(typed)) onChoose(typed);
            }
          }}
        />
      </div>
      {error && !index && <div className="slick-focus-desc">Couldn’t load your workspace’s emoji. Type a name.</div>}
      {!index && !error && <div className="slick-focus-desc">Loading emoji…</div>}
      <div className="slick-focus-emoji-grid">
        {results.map((name) => (
          <button
            key={name}
            type="button"
            className="c-button-unstyled slick-focus-emoji-option"
            title={`:${name}:`}
            aria-label={name}
            onClick={() => onChoose(`:${name}:`)}
          >
            <EmojiImage ctx={ctx} name={`:${name}:`} index={index} />
          </button>
        ))}
      </div>
      {index && !results.length && EMOJI.test(typed) && (
        <div>
          <ctx.elements.Button type="outline" size="small" onClick={() => onChoose(typed)}>
            Use {typed}
          </ctx.elements.Button>
        </div>
      )}
    </div>
  );
}
