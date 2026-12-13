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
import { DAY_PRESETS, dayPreset, SHORT_DAYS, summarize, type DayPreset } from './summary.ts';

export type SectionInfo = { id: string; name: string; emoji: string; detail: string };
export type Candidate = { kind: RuleKind; id: string; label: string; detail?: string };

export type EditorContext = {
  store: Store<FocusState>;
  sections: Store<SectionInfo[]>;
  /** A profile to open next, set when something outside the editor opens it. */
  focus: Store<string | null>;
  setState(update: (state: FocusState) => FocusState): void;
  candidates(): Candidate[];
  isPrivate(id: string): boolean;
  loadEmoji(): Promise<EmojiIndex>;
  /** How to turn a profile on, given the plugin's settings. */
  switchHint(): string;
  /** Marks the editor as open; the returned function marks it closed. */
  editing(): () => void;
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
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_RESULTS = 30;

const LEVEL_OPTIONS: SelectOption[] = LEVELS.map(({ value, label }) => ({ value, label }));
const DEFAULT = 'default';
const DAY_OPTIONS: SelectOption[] = [
  ...DAY_PRESETS.map(({ value, label }) => ({ value, label })),
  { value: 'custom', label: 'Custom' },
];

const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const formatTime = (value: string) => {
  const [hours = 0, minutes = 0] = value.split(':').map(Number);
  return timeFormat.format(new Date(2000, 0, 1, hours, minutes));
};
const HALF_HOURS = Array.from(
  { length: 48 },
  (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`,
);
const timeOptions = (current: string): SelectOption[] =>
  [...new Set([...HALF_HOURS, current])].toSorted().map((value) => ({ value, label: formatTime(value) }));

const STARTERS: { name: string; emoji: string; description: string; make(): Profile }[] = [
  {
    name: 'Deep work',
    emoji: ':dart:',
    description: 'Only the conversations you choose, with a status so people know you’re heads down.',
    make: () => ({
      ...newProfile('Deep work'),
      emoji: ':dart:',
      status: { enabled: true, text: 'Deep work', emoji: '', dnd: false },
    }),
  },
  {
    name: 'After hours',
    emoji: ':crescent_moon:',
    description: 'Hides the channels you choose on weekday evenings and overnight.',
    make: () => ({
      ...newProfile('After hours'),
      emoji: ':crescent_moon:',
      mode: 'hide',
      schedule: [{ days: [1, 2, 3, 4, 5], start: '18:00', end: '08:00' }],
    }),
  },
];

export function Editor({ ctx }: { ctx: EditorContext }) {
  const state = ctx.store.use();
  const focus = ctx.focus.use();
  const [selected, setSelected] = React.useState<string | null>(() => focus);
  React.useEffect(() => {
    if (!focus) return;
    setSelected(focus);
    ctx.focus.set(null);
  }, [ctx.focus, focus]);

  React.useEffect(() => ctx.editing(), [ctx.editing]);

  const profile = state.profiles.find((each) => each.id === selected);
  const create = (created: Profile) => {
    ctx.setState((current) => ({ ...current, profiles: [...current.profiles, created] }));
    setSelected(created.id);
  };

  return (
    <div className="slick-focus-editor">
      {profile ? (
        <ProfileDetail
          key={profile.id}
          ctx={ctx}
          profile={profile}
          active={profile.id === state.active}
          onBack={() => setSelected(null)}
          update={(change) =>
            ctx.setState((current) => ({
              ...current,
              profiles: current.profiles.map((each) => (each.id === profile.id ? change(each) : each)),
            }))
          }
          setActive={(on) => ctx.setState((current) => ({ ...current, active: on ? profile.id : null }))}
          remove={() => {
            setSelected(null);
            ctx.setState((current) => ({
              ...current,
              profiles: current.profiles.filter((each) => each.id !== profile.id),
              active: current.active === profile.id ? null : current.active,
            }));
          }}
        />
      ) : (
        <ProfileList ctx={ctx} state={state} open={setSelected} create={create} />
      )}
    </div>
  );
}

function ProfileList({
  ctx,
  state,
  open,
  create,
}: {
  ctx: EditorContext;
  state: FocusState;
  open(id: string): void;
  create(profile: Profile): void;
}) {
  const { Button } = ctx.elements;
  const blank = () => create(newProfile(state.profiles.length ? `Profile ${state.profiles.length + 1}` : 'Work'));
  return (
    <>
      <p className="slick-focus-intro">
        A focus profile hides the conversations you don’t need right now and quiets their notifications.{' '}
        {ctx.switchHint()}
      </p>
      {state.profiles.length ? (
        <fieldset className="c-fieldset">
          <legend className="c-legend">Your profiles</legend>
          <ul className="slick-focus-list">
            {state.profiles.map((profile) => {
              const active = profile.id === state.active;
              return (
                <li key={profile.id} className="slick-focus-list__item">
                  <button
                    type="button"
                    className="c-button-unstyled slick-focus-list__main"
                    onClick={() => open(profile.id)}
                  >
                    <EmojiTile ctx={ctx} name={profile.emoji} />
                    <span className="slick-focus-list__text">
                      <span className="slick-focus-list__name">
                        <strong>{profile.name}</strong>
                        {active && <span className="slick-focus-badge">On</span>}
                      </span>
                      <span className="slick-focus-list__summary">{summarize(profile, formatTime)}</span>
                    </span>
                    <span className="slick-focus-list__chevron" aria-hidden="true">
                      <ctx.elements.SvgIcon name="caret-right" size={16} />
                    </span>
                  </button>
                  <Switch
                    checked={active}
                    label={`Turn ${profile.name} ${active ? 'off' : 'on'}`}
                    onChange={(on) => ctx.setState((current) => ({ ...current, active: on ? profile.id : null }))}
                  />
                </li>
              );
            })}
          </ul>
          <div className="slick-focus-actions">
            <Button type="outline" size="medium" onClick={blank}>
              Create a profile
            </Button>
          </div>
        </fieldset>
      ) : (
        <fieldset className="c-fieldset">
          <legend className="c-legend">Get started</legend>
          <div className="c-hint slick-focus-hint">Pick a starting point. You can change everything afterwards.</div>
          <ul className="slick-focus-list">
            {STARTERS.map((starter) => (
              <li key={starter.name} className="slick-focus-list__item">
                <button
                  type="button"
                  className="c-button-unstyled slick-focus-list__main"
                  onClick={() => create(starter.make())}
                >
                  <EmojiTile ctx={ctx} name={starter.emoji} />
                  <span className="slick-focus-list__text">
                    <strong className="slick-focus-list__name">{starter.name}</strong>
                    <span className="slick-focus-list__summary">{starter.description}</span>
                  </span>
                  <span className="slick-focus-list__chevron" aria-hidden="true">
                    <ctx.elements.SvgIcon name="caret-right" size={16} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="slick-focus-actions">
            <Button type="outline" size="medium" onClick={blank}>
              Start from scratch
            </Button>
          </div>
        </fieldset>
      )}
    </>
  );
}

function ProfileDetail({
  ctx,
  profile,
  active,
  onBack,
  update,
  setActive,
  remove,
}: {
  ctx: EditorContext;
  profile: Profile;
  active: boolean;
  onBack(): void;
  update: Update;
  setActive(on: boolean): void;
  remove(): void;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const [picking, setPicking] = React.useState<'icon' | 'status' | null>(null);
  const { Button, BasicSelect } = ctx.elements;
  const status = profile.status;
  const fallback = profile.mode === 'allow' ? 'Hide' : 'Show and notify';
  const dmOptions: SelectOption[] = [{ value: DEFAULT, label: `${fallback} (default)` }, ...LEVEL_OPTIONS];
  const pick = (value: Level | null) => dmOptions.find((option) => option.value === (value ?? DEFAULT));
  const setMode = (mode: Mode) => update((p) => ({ ...p, mode }));

  return (
    <>
      <button type="button" className="c-button-unstyled slick-focus-back" onClick={onBack}>
        <ctx.elements.SvgIcon name="arrow-left" size={16} />
        All profiles
      </button>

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
          <Switch checked={active} label={`Turn ${profile.name} ${active ? 'off' : 'on'}`} onChange={setActive} />
          <span>{active ? 'On' : 'Off'}</span>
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

      <div className="slick-focus-divider" />

      <fieldset className="c-fieldset">
        <legend className="c-legend">When this profile is on, show:</legend>
        <div role="radiogroup" className="c-radiogroup">
          <Check
            type="radio"
            name={`slick-focus-mode-${profile.id}`}
            checked={profile.mode === 'allow'}
            onChange={() => setMode('allow')}
            label="Only the conversations I choose"
            subtext="Everything else is hidden from your sidebar, unread counts, search and notifications."
          />
          <Check
            type="radio"
            name={`slick-focus-mode-${profile.id}`}
            checked={profile.mode === 'hide'}
            onChange={() => setMode('hide')}
            label="Everything except the conversations I choose"
            subtext="Hide or quiet just the ones you add below."
          />
        </div>
      </fieldset>

      <fieldset className="c-fieldset">
        <legend className="c-legend">
          {profile.mode === 'allow' ? 'Conversations to show' : 'Conversations to hide'}
        </legend>
        <div className="c-hint slick-focus-hint">
          Add channels, people, group DMs or whole sidebar sections. A conversation’s own setting beats its section’s.
        </div>
        <RuleSearch ctx={ctx} profile={profile} update={update} />
        <RuleList ctx={ctx} profile={profile} update={update} />
      </fieldset>

      <fieldset className="c-fieldset">
        <legend className="c-legend">Other direct messages</legend>
        <div className="c-hint slick-focus-hint">For DMs and group DMs you haven’t added above.</div>
        <div className="slick-focus-fields">
          <label className="slick-focus-field-label" htmlFor={`slick-focus-dms-${profile.id}`}>
            Direct messages
          </label>
          <BasicSelect
            selectId={`slick-focus-dms-${profile.id}`}
            width={280}
            size="medium"
            options={dmOptions}
            selectedOption={pick(profile.allDms)}
            onSelectionChange={(option) =>
              update((p) => ({ ...p, allDms: option.value === DEFAULT ? null : (option.value as Level) }))
            }
          />
          <label className="slick-focus-field-label" htmlFor={`slick-focus-mpims-${profile.id}`}>
            Group DMs
          </label>
          <BasicSelect
            selectId={`slick-focus-mpims-${profile.id}`}
            width={280}
            size="medium"
            options={dmOptions}
            selectedOption={pick(profile.allMpims)}
            onSelectionChange={(option) =>
              update((p) => ({ ...p, allMpims: option.value === DEFAULT ? null : (option.value as Level) }))
            }
          />
        </div>
      </fieldset>

      <div className="slick-focus-divider" />

      <fieldset className="c-fieldset">
        <legend className="c-legend">Status and notifications</legend>
        <Check
          checked={status.enabled}
          onChange={(enabled) => update((p) => ({ ...p, status: { ...p.status, enabled } }))}
          label="Set my status while this profile is on"
          subtext="Your previous status comes back when it turns off."
        />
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
              className="c-input_text"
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
        <Check
          checked={status.dnd}
          onChange={(dnd) => update((p) => ({ ...p, status: { ...p.status, dnd } }))}
          label="Pause notifications"
          subtext="Turns on Do Not Disturb, which also pauses the conversations this profile shows."
        />
      </fieldset>

      <div className="slick-focus-divider" />

      <fieldset className="c-fieldset">
        <legend className="c-legend">Schedule</legend>
        <div className="c-hint slick-focus-hint">
          Turns this profile on at the start of each time and off at the end, in this computer’s time zone. Switching by
          hand lasts until the next start or end.
        </div>
        <ScheduleEditor ctx={ctx} profile={profile} update={update} />
      </fieldset>

      <div className="slick-focus-divider" />

      <div className="slick-focus-delete">
        <Button
          type="danger"
          size="medium"
          onClick={() => (confirming ? remove() : setConfirming(true))}
          onBlur={() => setConfirming(false)}
        >
          {confirming ? `Click again to delete ${profile.name}` : 'Delete profile'}
        </Button>
      </div>
    </>
  );
}

function Check({
  type = 'checkbox',
  name,
  checked,
  onChange,
  label,
  subtext,
}: {
  type?: 'checkbox' | 'radio';
  name?: string;
  checked: boolean;
  onChange(checked: boolean): void;
  label: string;
  subtext?: string;
}) {
  // Slack's own label markup, so its Preferences styles apply.
  return (
    <label className={`c-label c-label--inline c-label--pointer${subtext ? ' c-label--with_subtext' : ''}`}>
      <span className="c-label__text">
        {label}
        {subtext && <span className="c-label__subtext">{subtext}</span>}
      </span>
      <span className="c-label__children">
        <input
          className={type === 'radio' ? 'c-input_radio' : 'c-input_checkbox'}
          type={type}
          name={name}
          checked={checked}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
      </span>
    </label>
  );
}

function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange(checked: boolean): void }) {
  return (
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

function SearchField({
  placeholder,
  label,
  value,
  onChange,
  onKeyDown,
  onFocus,
  onBlur,
  autoFocus,
  expanded,
}: {
  placeholder: string;
  label: string;
  value: string;
  onChange(value: string): void;
  onKeyDown?(event: React.KeyboardEvent<HTMLInputElement>): void;
  onFocus?(): void;
  onBlur?(): void;
  autoFocus?: boolean;
  expanded?: boolean;
}) {
  return (
    <div className="c-input_text_icon slick-focus-search__field">
      <i className="c-icon c-input_text_icon__icon c-icon--search c-icon--inherit" aria-hidden="true" />
      <input
        type="text"
        className="c-input_text c-input_text--with_icon"
        placeholder={placeholder}
        aria-label={label}
        aria-expanded={expanded}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    </div>
  );
}

function RuleSearch({ ctx, profile, update }: { ctx: EditorContext; profile: Profile; update: Update }) {
  const sections = ctx.sections.use();
  const [query, setQuery] = React.useState('');
  const [selected, setSelected] = React.useState(0);
  const [focused, setFocused] = React.useState(false);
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
  const open = focused && query.trim().length > 0;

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
      <SearchField
        placeholder="Search to add channels, people and sections"
        label="Add a conversation"
        value={query}
        expanded={open && results.length > 0}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(value) => {
          setQuery(value);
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
      {open && (
        <div className="slick-focus-results" role="listbox" aria-label="Matches">
          {results.map((candidate, index) => (
            <div
              key={`${candidate.kind}:${candidate.id}`}
              role="option"
              aria-selected={index === active}
              className="slick-focus-result"
              onMouseEnter={() => setSelected(index)}
              // Keep focus in the field so the list stays open.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(candidate)}
            >
              <KindIcon ctx={ctx} kind={candidate.kind} id={candidate.id} size={20} />
              <span className="slick-focus-result__label">{candidate.label}</span>
              <span className="slick-focus-result__detail">{candidate.detail || KIND_LABEL[candidate.kind]}</span>
            </div>
          ))}
          {!results.length && <div className="slick-focus-result slick-focus-result--empty">No matches</div>}
        </div>
      )}
    </div>
  );
}

function KindIcon({ ctx, kind, id, size }: { ctx: EditorContext; kind: RuleKind; id: string; size: number }) {
  if (kind === 'person') return <ctx.elements.Avatar userId={id} size={size} className="slick-focus-avatar" />;
  const name =
    kind === 'section' ? 'section' : kind === 'mpim' ? 'direct-messages' : ctx.isPrivate(id) ? 'lock' : 'channel';
  return (
    <span
      className={`slick-focus-kind${size >= 32 ? ' slick-focus-kind--tile' : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <ctx.elements.SvgIcon name={name} size={size >= 32 ? 20 : 16} />
    </span>
  );
}

function RuleList({ ctx, profile, update }: { ctx: EditorContext; profile: Profile; update: Update }) {
  const rules = profile.rules.toSorted(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.label.localeCompare(b.label),
  );
  if (!rules.length)
    return (
      <div className="slick-focus-none">
        {profile.mode === 'allow'
          ? 'Nothing added yet, so this profile hides every channel. DMs follow the setting below.'
          : 'Nothing added yet, so this profile doesn’t hide anything.'}
      </div>
    );
  const same = (rule: Rule) => (each: Rule) => each.kind === rule.kind && each.id === rule.id;
  return (
    <ul className="slick-focus-entities">
      {rules.map((rule) => (
        <li key={`${rule.kind}:${rule.id}`} className="slick-focus-entity">
          <KindIcon ctx={ctx} kind={rule.kind} id={rule.id} size={36} />
          <span className="slick-focus-entity__text">
            <strong className="slick-focus-entity__name" title={rule.label}>
              {rule.label.replace(/^#/, '')}
            </strong>
            <span className="slick-focus-entity__sub">{KIND_LABEL[rule.kind]}</span>
          </span>
          <ctx.elements.BasicSelect
            selectId={`slick-focus-rule-${profile.id}-${rule.kind}-${rule.id}`}
            ariaLabel={`What happens to ${rule.label}`}
            width={220}
            size="medium"
            options={LEVEL_OPTIONS}
            selectedOption={LEVEL_OPTIONS.find((option) => option.value === rule.level)}
            onSelectionChange={(option) =>
              update((p) => ({
                ...p,
                rules: p.rules.map((each) => (same(rule)(each) ? { ...each, level: option.value as Level } : each)),
              }))
            }
          />
          <button
            type="button"
            className="c-link--button slick-focus-remove"
            aria-label={`Remove ${rule.label}`}
            onClick={() => update((p) => ({ ...p, rules: p.rules.filter((each) => !same(rule)(each)) }))}
          >
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}

function ScheduleEditor({ ctx, profile, update }: { ctx: EditorContext; profile: Profile; update: Update }) {
  const change = (index: number, patch: Partial<Window>) =>
    update((p) => ({ ...p, schedule: p.schedule.map((each, i) => (i === index ? { ...each, ...patch } : each)) }));
  return (
    <div className="slick-focus-schedule">
      {profile.schedule.map((window, index) => (
        <ScheduleWindow
          key={index}
          ctx={ctx}
          id={`${profile.id}-${index}`}
          window={window}
          change={(patch) => change(index, patch)}
          remove={() => update((p) => ({ ...p, schedule: p.schedule.filter((_, i) => i !== index) }))}
        />
      ))}
      <div>
        <ctx.elements.Button
          type="outline"
          size="medium"
          onClick={() =>
            update((p) => ({
              ...p,
              schedule: [...p.schedule, { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' }],
            }))
          }
        >
          {profile.schedule.length ? 'Add another time' : 'Add a time'}
        </ctx.elements.Button>
      </div>
    </div>
  );
}

function ScheduleWindow({
  ctx,
  id,
  window,
  change,
  remove,
}: {
  ctx: EditorContext;
  id: string;
  window: Window;
  change(patch: Partial<Window>): void;
  remove(): void;
}) {
  const { BasicSelect } = ctx.elements;
  const [custom, setCustom] = React.useState(() => dayPreset(window.days) === 'custom');
  const preset: DayPreset = custom ? 'custom' : dayPreset(window.days);
  const starts = React.useMemo(() => timeOptions(window.start), [window.start]);
  const ends = React.useMemo(() => timeOptions(window.end), [window.end]);
  return (
    <div className="slick-focus-window">
      <div className="slick-focus-window__row">
        <BasicSelect
          selectId={`slick-focus-days-${id}`}
          ariaLabel="Days"
          width={150}
          size="medium"
          options={DAY_OPTIONS}
          selectedOption={DAY_OPTIONS.find((option) => option.value === preset)}
          onSelectionChange={(option) => {
            const chosen = DAY_PRESETS.find((each) => each.value === option.value);
            setCustom(!chosen);
            if (chosen) change({ days: chosen.days });
          }}
        />
        <span className="slick-focus-window__word">from</span>
        <BasicSelect
          selectId={`slick-focus-start-${id}`}
          ariaLabel="Start"
          width={130}
          size="medium"
          maxListHeight={240}
          options={starts}
          selectedOption={starts.find((option) => option.value === window.start)}
          onSelectionChange={(option) => change({ start: option.value })}
        />
        <span className="slick-focus-window__word">to</span>
        <BasicSelect
          selectId={`slick-focus-end-${id}`}
          ariaLabel="End"
          width={130}
          size="medium"
          maxListHeight={240}
          options={ends}
          selectedOption={ends.find((option) => option.value === window.end)}
          onSelectionChange={(option) => change({ end: option.value })}
        />
        {window.end <= window.start && <span className="slick-focus-window__word">the next day</span>}
        <button type="button" className="c-link--button slick-focus-remove" onClick={remove}>
          Remove
        </button>
      </div>
      {preset === 'custom' && (
        <div className="slick-focus-days" role="group" aria-label="Days">
          {SHORT_DAYS.map((day, value) => (
            <label key={value} className="c-label c-label--inline c-label--pointer" title={DAY_NAMES[value]}>
              <span className="c-label__text">{day}</span>
              <span className="c-label__children">
                <input
                  className="c-input_checkbox"
                  type="checkbox"
                  aria-label={DAY_NAMES[value]}
                  checked={window.days.includes(value)}
                  onChange={(event) =>
                    change({
                      days: event.currentTarget.checked
                        ? [...window.days, value].toSorted((a, b) => a - b)
                        : window.days.filter((each) => each !== value),
                    })
                  }
                />
              </span>
            </label>
          ))}
        </div>
      )}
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

function EmojiTile({ ctx, name }: { ctx: EditorContext; name: string }) {
  return (
    <span className="slick-focus-tile" aria-hidden="true">
      <EmojiImage ctx={ctx} name={name} />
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
      <SearchField
        placeholder="Search all emoji"
        label="Search emoji"
        autoFocus
        value={query}
        onChange={setQuery}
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
      {error && !index && <div className="c-hint">Couldn’t load your workspace’s emoji. Type a name.</div>}
      {!index && !error && <div className="c-hint">Loading emoji…</div>}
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

export function ManagePanel({ ctx, open }: { ctx: EditorContext; open(): void }) {
  const count = ctx.store.use().profiles.length;
  return (
    <div className="slick-focus-manage">
      <div className="slick-focus-manage__text">
        <div className="slick-focus-manage__label">Profiles</div>
        <div className="slick-focus-manage__description">
          {count ? `You have ${count} ${count === 1 ? 'profile' : 'profiles'}. ` : 'No profiles yet. '}Create and edit
          them in their own Preferences tab.
        </div>
      </div>
      <ctx.elements.Button type="outline" size="small" onClick={open}>
        Open Focus profiles
      </ctx.elements.Button>
    </div>
  );
}
