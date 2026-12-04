import {
  ACTIVITY_SEEDS,
  HOVER_SEEDS,
  type Catalog,
  type CatalogEntry,
  MESSAGE_SEEDS,
  normalizeEmoji,
  parseAction,
  SURFACES,
  type Surface,
} from './actions.ts';

export type ActionSetting = `${Surface}${'Right' | 'Left'}`;
export type Values = Record<ActionSetting, string>;
type ReadStore<T> = { use(): T };

export type EditorHost = {
  catalog: ReadStore<Catalog>;
  values: ReadStore<Values>;
  setAction(key: ActionSetting, value: string): void;
};

export const EDITOR_CSS = `
.slick-swipe-editor { display: flex; flex-direction: column; gap: 14px; padding: 14px 16px; }
.slick-swipe-hint { margin: 0; color: var(--dt_color-content-sec, #9a9a9a); font-size: 13px; }
.slick-swipe-surface { display: flex; flex-direction: column; gap: 6px; }
.slick-swipe-surface-title { font-weight: 700; }
.slick-swipe-setting {
  display: grid; grid-template-columns: 110px minmax(0, 1fr); align-items: center; gap: 8px;
  padding: 6px 8px; border-radius: 8px;
  border: 1px solid var(--dt_color-otl-ter);
  background: var(--dt_color-base-sec, #f8f8f8);
}
.slick-swipe-direction { font-size: 13px; white-space: nowrap; }
.slick-swipe-fields { display: flex; gap: 6px; min-width: 0; }
.slick-swipe-select, .slick-swipe-emoji {
  min-width: 0; padding: 4px 8px; border-radius: 6px;
  border: 1px solid var(--dt_color-otl-ter);
  background: var(--dt_color-base-pry, #fff); color: inherit;
}
.slick-swipe-select { flex: 1; cursor: pointer; }
.slick-swipe-emoji { width: 150px; }
.slick-swipe-emoji[aria-invalid='true'] { border-color: var(--dt_color-content-imp, #e01e5a); }
`;

const DEFAULT_EMOJI = 'white_check_mark';

function Options({ title, entries }: { title: string; entries: CatalogEntry[] }) {
  if (!entries.length) return null;
  return (
    <optgroup label={title}>
      {entries.map((entry) => (
        <option key={entry.key} value={entry.key}>
          {entry.name}
        </option>
      ))}
    </optgroup>
  );
}

function EmojiField({ value, save, label }: { value: string; save: (emoji: string) => void; label: string }) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const valid = !!normalizeEmoji(draft);
  const commit = () => {
    const emoji = normalizeEmoji(draft);
    if (emoji && emoji !== value) save(emoji);
    else setDraft(value);
  };
  return (
    <input
      className="slick-swipe-emoji"
      type="text"
      aria-label={label}
      aria-invalid={!valid}
      spellCheck={false}
      value={draft}
      placeholder={DEFAULT_EMOJI}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(value);
      }}
    />
  );
}

function ActionRow({
  host,
  surface,
  side,
  catalog,
  value,
}: {
  host: EditorHost;
  surface: (typeof SURFACES)[number];
  side: 'Right' | 'Left';
  catalog: Catalog;
  value: string;
}) {
  const key = `${surface.id}${side}` as ActionSetting;
  const direction = side === 'Right' ? 'Swipe right →' : '← Swipe left';
  const parsed = parseAction(value);
  const activity = surface.id === 'activity';
  const seeds = activity ? ACTIVITY_SEEDS : MESSAGE_SEEDS;
  const found = activity ? catalog.activity : catalog.message;
  const actions = found.filter((entry) => !/^(app|hover):/.test(entry.key));
  const apps = found.filter((entry) => entry.key.startsWith('app:'));
  const hovers = [...HOVER_SEEDS, ...found.filter((entry) => entry.key.startsWith('hover:'))];
  const reactValue = parsed.kind === 'react' ? value : `react:${DEFAULT_EMOJI}`;
  const known =
    [...seeds, ...(activity ? HOVER_SEEDS : []), ...found].some((entry) => entry.key === value) ||
    parsed.kind === 'react' ||
    !value;
  const label = `${surface.title}: ${direction}`;

  return (
    <div className="slick-swipe-setting">
      <span className="slick-swipe-direction">{direction}</span>
      <span className="slick-swipe-fields">
        <select
          className="slick-swipe-select"
          aria-label={label}
          value={parsed.kind === 'react' ? reactValue : value}
          onChange={(event) => host.setAction(key, event.currentTarget.value)}
        >
          <option value="">Nothing</option>
          {!known && <option value={value}>{value.replace(/^\w+:/, '')} (not available here yet)</option>}
          {activity && <Options title="Hover buttons" entries={hovers} />}
          <Options title={activity ? 'Activity menu' : 'Message actions'} entries={seeds} />
          <Options title="More from the menu" entries={actions} />
          <Options title="App shortcuts" entries={apps} />
          {!activity && (
            <optgroup label="Reactions">
              <option value={reactValue}>React with an emoji…</option>
            </optgroup>
          )}
        </select>
        {parsed.kind === 'react' && (
          <EmojiField
            value={parsed.emoji}
            label={`${label}: emoji name`}
            save={(emoji) => host.setAction(key, `react:${emoji}`)}
          />
        )}
      </span>
    </div>
  );
}

export function SwipeEditor({ host }: { host: EditorHost }) {
  const catalog = host.catalog.use();
  const values = host.values.use();
  return (
    <div className="slick-swipe-editor">
      <p className="slick-swipe-hint">
        Swipe a message or Activity item sideways with two fingers. Letting go past the line runs the action set for
        that direction. Right-click a message or an Activity item once to add the rest of its menu, like app shortcuts,
        to these lists.
      </p>
      {SURFACES.map((surface) => (
        <section key={surface.id} className="slick-swipe-surface" aria-label={surface.title}>
          <span className="slick-swipe-surface-title">{surface.title}</span>
          {(['Right', 'Left'] as const).map((side) => (
            <ActionRow
              key={side}
              host={host}
              surface={surface}
              side={side}
              catalog={catalog}
              value={values[`${surface.id}${side}`]}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
