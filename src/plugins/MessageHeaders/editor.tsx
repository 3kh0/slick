import type { SlickAPI } from '$slick';
import { type ActionEntry, actionName, iconFor, OWN_ACTIONS, SLACK_ACTIONS } from './actions.ts';
import { describe, type EditorContext, type Field, GALLERY_HINTS, GROUPS, previewOf, SPECS } from './catalog.ts';
import { aroundOf, celebrationsOn, colorOf, sizeOf, type Store, useStatusContext } from './header.tsx';
import {
  arrange,
  BIG,
  CUSTOM,
  DEFAULT_LAYOUT,
  GAP,
  ICONS,
  type Item,
  type ItemType,
  type Layout,
  makeItem,
  MAX_ITEMS,
  moveItem,
  nextId,
  type Options,
  PRESETS,
  REPEATABLE,
  SMALL,
} from './layout.ts';
import { type Facts, factsOf } from './text.ts';

export type EditorHost = {
  api: SlickAPI;
  layout: Store<Layout>;
  plugins: Store<ActionEntry[]>;
  Slack: React.ComponentType<{ part: string; [prop: string]: unknown }>;
  change(layout: Layout): void;
  /** Looks for actions other plugins add to a person's right-click menu. */
  discover(): void;
};

type View = 'item' | 'add' | 'header';
type Change = (options: Partial<Options>) => void;
/** With `focus`, for when the control that was used is about to disappear. */
type Select = (id: number | undefined, focus?: boolean) => void;

const DRAG_START = 5;
/** Seconds since the example message was sent, to match its “5 minutes ago”. */
const SENT_AGO = 300;

function useFacts(api: SlickAPI): Facts {
  const id = api.members.getCurrentMemberId() ?? '';
  const member = api.members.useMember(id);
  const raw = api.redux.useReduxState((): typeof member => api.redux.getRawState()?.members?.[id]);
  const time24 = !!api.redux.useReduxState((state) => state.userPrefs?.time24);
  const statusContext = useStatusContext(api, id);
  const now = Date.now();
  const name = member?.profile?.display_name || member?.profile?.real_name || member?.real_name || 'You';
  return factsOf(
    { id, person: true, name, ts: `${Math.floor(now / 1000) - SENT_AGO}.000000` },
    member,
    raw,
    { id, zone: member?.tz, time24 },
    true,
    now,
    statusContext,
  );
}

// ---- the example header ----------------------------------------------------

function Face({ host, item, layout, facts }: { host: EditorHost; item: Item; layout: Layout; facts: Facts }) {
  const { SvgIcon, Emoji } = host.api.elements;
  const { Slack } = host;
  const plugins = host.plugins.use();
  const celebrations = !!host.api.redux.useReduxState(celebrationsOn);
  const { type, options } = item;
  if (type === 'push') return <span className="slick-header-editor__line" />;

  const size = sizeOf(options, layout);
  const [before, after] = type === 'separator' ? ['', ''] : aroundOf(options);
  const { text, emoji } = previewOf(item, facts, Date.now());
  let drawn: React.ReactNode = text;
  if (type === 'presence') drawn = <span className="slick-header-editor__dot" />;
  if (type === 'badges')
    drawn = (
      <span className="slick-header-editor__badges">
        {options.vip && <SvgIcon name="vip-filled" size={18} />}
        {options.app && <Slack part="BaseAppBadge" isInSenderLine />}
        {options.via && <span>via App</span>}
        {options.celebration && celebrations && <span>1 year</span>}
        {!options.vip && !options.app && !options.via && !(options.celebration && celebrations) && '—'}
      </span>
    );
  if (type === 'status')
    drawn = (
      <>
        {emoji && <Emoji element={{ type: 'emoji', name: emoji }} emojiSize="small" isEmojiTooltipHidden />}
        {emoji && text && ' '}
        {text && <Slack part="BaseCustomStatusText" memberId={facts.id} text={text} emojiSize="small" />}
      </>
    );
  if (type === 'button')
    drawn = (
      <span className={`slick-headers__button slick-headers__button--${options.face}`}>
        {options.face !== 'text' && <SvgIcon name={options.icon} size={Math.round(size * 1.25)} />}
        {options.face !== 'icon' && <span>{options.label || actionName(options.action, options.text, plugins)}</span>}
      </span>
    );
  return (
    <span
      className="slick-header-editor__face"
      style={{ fontSize: size, fontWeight: options.weight, color: colorOf(options.color) }}
    >
      {before}
      {drawn}
      {after}
    </span>
  );
}

function reasons(layout: Layout, facts: Facts): Map<number, string | undefined> {
  const now = Date.now();
  const why = new Map(layout.items.map((item) => [item.id, previewOf(item, facts, now).why]));
  const showing = arrange(layout.items, (item) => !why.get(item.id));
  for (const item of layout.items)
    if (item.type === 'separator' && showing.get(item.id) === 'hidden')
      why.set(item.id, 'Hidden, because there’s nothing to separate here.');
  return why;
}

type Drag = { id: number; x: number; y: number; startX: number; startY: number; dx: number; dy: number; on: boolean };

function ExampleHeader({
  host,
  layout,
  facts,
  view,
  selected,
  refocus,
  select,
  open,
  onMove,
}: {
  host: EditorHost;
  layout: Layout;
  facts: Facts;
  view: View;
  selected: number | undefined;
  refocus: React.RefObject<boolean>;
  select: Select;
  open: (view: View) => void;
  onMove: () => void;
}) {
  const { SvgIcon } = host.api.elements;
  const root = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<Drag | null>(null);
  const dropped = React.useRef(false);
  const [dragging, setDragging] = React.useState<number>();
  const why = reasons(layout, facts);
  const { items } = layout;

  const nodeOf = (id: number | undefined) => root.current?.querySelector<HTMLElement>(`[data-item="${id}"]`);

  // Reordering moves the item's own place, so follow the pointer from wherever it now sits.
  const place = () => {
    const state = drag.current;
    const node = state?.on ? nodeOf(state.id) : undefined;
    if (!state || !node) return;
    node.style.transform = '';
    const home = node.getBoundingClientRect();
    node.style.transform = `translate(${state.x - state.dx - home.left}px, ${state.y - state.dy - home.top}px)`;
  };
  React.useLayoutEffect(place);
  React.useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const add = root.current?.querySelector<HTMLElement>('.slick-header-editor__add');
    (nodeOf(selected) ?? add)?.focus({ preventScroll: true });
  });

  const onPointerMove = (event: React.PointerEvent) => {
    // Letting go outside the row before a drag starts is never reported here.
    if (!event.buttons) drag.current = null;
    const state = drag.current;
    if (!state) return;
    state.x = event.clientX;
    state.y = event.clientY;
    if (!state.on) {
      if (Math.hypot(state.x - state.startX, state.y - state.startY) < DRAG_START) return;
      state.on = true;
      root.current?.setPointerCapture(event.pointerId);
      setDragging(state.id);
      select(state.id);
    }
    let nearest: { index: number; box: DOMRect } | undefined;
    let best = Infinity;
    items.forEach((item, index) => {
      const box = item.id === state.id ? undefined : nodeOf(item.id)?.getBoundingClientRect();
      if (!box) return;
      const distance =
        Math.abs(state.x - (box.left + box.width / 2)) + 3 * Math.abs(state.y - (box.top + box.height / 2));
      if (distance < best) {
        best = distance;
        nearest = { index, box };
      }
    });
    if (nearest) {
      const from = items.findIndex((item) => item.id === state.id);
      const after = state.x > nearest.box.left + nearest.box.width / 2;
      const target = nearest.index + (after ? 1 : 0);
      const next = moveItem(items, state.id, target > from ? target - 1 : target);
      if (next !== items) host.change({ ...layout, items: next });
    }
    place();
    onMove();
  };
  const drop = () => {
    const state = drag.current;
    drag.current = null;
    if (!state?.on) return;
    const node = nodeOf(state.id);
    if (node) node.style.transform = '';
    setDragging(undefined);
    onMove();
    // A click follows every drop, and must not count as one.
    dropped.current = true;
    setTimeout(() => (dropped.current = false), 0);
  };

  const onKeyDown = (event: React.KeyboardEvent, item: Item) => {
    const index = items.indexOf(item);
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (step) {
      const next = items[index + step];
      if (next && event.shiftKey) {
        host.change({ ...layout, items: moveItem(items, item.id, index + step) });
        refocus.current = true;
      } else if (next) {
        select(next.id);
        nodeOf(next.id)?.focus({ preventScroll: true });
      }
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      host.change({ ...layout, items: items.filter((other) => other !== item) });
      select((items[index + 1] ?? items[index - 1])?.id, true);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={root}
      className={`slick-header-editor__row slick-header-editor__row--${layout.fit}`}
      style={{ columnGap: layout.gap }}
      onPointerMove={onPointerMove}
      onPointerUp={drop}
      onPointerCancel={drop}
      onClickCapture={(event) => dropped.current && event.stopPropagation()}
    >
      {items.map((item) => {
        const { name } = SPECS[item.type];
        const chosen = view === 'item' && item.id === selected;
        const classes = [
          `c-button-unstyled slick-header-editor__item slick-header-editor__item--${item.type}`,
          why.get(item.id) && 'slick-header-editor__item--sample',
          chosen && 'slick-header-editor__item--selected',
          dragging === item.id && 'slick-header-editor__item--dragging',
        ];
        return (
          <button
            key={item.id}
            type="button"
            data-item={item.id}
            className={classes.filter(Boolean).join(' ')}
            aria-label={name}
            aria-pressed={chosen}
            title={name}
            onPointerDown={(event) => {
              if (event.button) return;
              const box = event.currentTarget.getBoundingClientRect();
              const { clientX: x, clientY: y } = event;
              drag.current = {
                id: item.id,
                x,
                y,
                startX: x,
                startY: y,
                dx: x - box.left,
                dy: y - box.top,
                on: false,
              };
            }}
            onClick={() => select(item.id)}
            onKeyDown={(event) => onKeyDown(event, item)}
          >
            <Face host={host} item={item} layout={layout} facts={facts} />
          </button>
        );
      })}
      <button
        type="button"
        className={`c-button-unstyled slick-header-editor__add${view === 'add' ? ' slick-header-editor__add--open' : ''}`}
        aria-label="Add something"
        title="Add something"
        onClick={() => open(view === 'add' ? 'header' : 'add')}
      >
        <SvgIcon name="plus" size={14} />
      </button>
    </div>
  );
}

// ---- controls --------------------------------------------------------------

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="slick-header-editor__field">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      {children}
    </div>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const id = React.useId();
  return (
    <div className="slick-header-editor__field slick-header-editor__field--toggle">
      <label htmlFor={id}>{label}</label>
      <span className="c-switch c-switch--small">
        <input
          id={id}
          className="c-switch__input"
          type="checkbox"
          role="switch"
          checked={value}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <span className="c-switch__visual" />
      </span>
    </div>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <Row label={label}>
      <div className="slick-header-editor__choice" role="group" aria-label={label}>
        {options.map(([option, name]) => (
          <button
            key={option}
            type="button"
            className="c-button-unstyled"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
          >
            {name}
          </button>
        ))}
      </div>
    </Row>
  );
}

function Range({
  label,
  value,
  min,
  max,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const id = React.useId();
  return (
    <Row label={label} htmlFor={id}>
      <div className="slick-header-editor__range">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={value}
          aria-label={label || 'Size'}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
        />
        <output htmlFor={id}>
          {value}
          {unit}
        </output>
      </div>
    </Row>
  );
}

function TemplateField({
  field,
  value,
  onChange,
}: {
  field: Extract<Field, { kind: 'template' }>;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  const insert = (token: string) => {
    const box = input.current;
    const from = box?.selectionStart ?? value.length;
    const to = box?.selectionEnd ?? value.length;
    const before = value.slice(0, from);
    const space = field.key === 'text' && before && !/[\s(]$/.test(before) ? ' ' : '';
    const added = `${space}{${token}}`;
    onChange(before + added + value.slice(to));
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(from + added.length, from + added.length);
    });
  };
  return (
    <div className="slick-header-editor__stack">
      <label htmlFor={id}>{field.label}</label>
      <input
        id={id}
        ref={input}
        type="text"
        value={value}
        maxLength={200}
        spellCheck={false}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <div className="slick-header-editor__tokens">
        {field.tokens.map((token) => (
          <button key={token} type="button" className="c-button-unstyled" onClick={() => insert(token)}>
            {`{${token}}`}
          </button>
        ))}
      </div>
    </div>
  );
}

function ActionField({ value, plugins, onChange }: { value: string; plugins: ActionEntry[]; onChange: Change }) {
  const id = React.useId();
  const groups: [string, ActionEntry[]][] = [
    ['Your own', OWN_ACTIONS],
    ['From the right-click menu', SLACK_ACTIONS],
    ['Added by plugins', plugins],
  ];
  const known = groups.some(([, entries]) => entries.some((entry) => entry.id === value));
  return (
    <Row label="Action" htmlFor={id}>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const action = event.currentTarget.value;
          onChange({ action, icon: iconFor(action) });
        }}
      >
        {!known && <option value={value}>Not available right now</option>}
        {groups.map(([title, entries]) =>
          entries.length ? (
            <optgroup key={title} label={title}>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </optgroup>
          ) : null,
        )}
      </select>
    </Row>
  );
}

function FieldControl({
  field,
  options,
  plugins,
  change,
}: {
  field: Field;
  options: Options;
  plugins: ActionEntry[];
  change: Change;
}) {
  const id = React.useId();
  const { key, label } = field;
  const set = (value: unknown) => change({ [key]: value });
  switch (field.kind) {
    case 'toggle':
      return <Toggle label={label} value={options[key] === true} onChange={set} />;
    case 'choice':
      return <Choice label={label} value={String(options[key])} options={field.options} onChange={set} />;
    case 'range':
      return <Range label={label} value={Number(options[key])} min={field.min} max={field.max} onChange={set} />;
    case 'template':
      return <TemplateField field={field} value={String(options[key])} onChange={set} />;
    case 'action':
      return <ActionField value={options.action} plugins={plugins} onChange={change} />;
    case 'select':
      return (
        <Row label={label} htmlFor={id}>
          <select id={id} value={String(options[key])} onChange={(event) => set(event.currentTarget.value)}>
            {field.options.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </Row>
      );
  }
}

function ColorField({ value, change }: { value: string; change: Change }) {
  const custom = value.startsWith('#');
  return (
    <Row label="Color">
      <div className="slick-header-editor__colors">
        {(['normal', 'muted', 'link'] as const).map((color) => (
          <button
            key={color}
            type="button"
            className="c-button-unstyled slick-header-editor__color"
            style={{ background: colorOf(color) }}
            title={{ normal: 'Normal', muted: 'Muted', link: 'Link' }[color]}
            aria-label={{ normal: 'Normal', muted: 'Muted', link: 'Link' }[color]}
            aria-pressed={value === color}
            onClick={() => change({ color })}
          />
        ))}
        <label
          className="slick-header-editor__color slick-header-editor__color--custom"
          data-chosen={custom || undefined}
          style={custom ? { background: value } : undefined}
          title="Pick a color"
        >
          <input
            type="color"
            aria-label="Pick a color"
            value={custom ? value : '#e8912d'}
            onChange={(event) => change({ color: event.currentTarget.value })}
          />
        </label>
      </div>
    </Row>
  );
}

function LookControls({ host, item, change }: { host: EditorHost; item: Item; change: Change }) {
  const { SvgIcon } = host.api.elements;
  const plugins = host.plugins.use();
  const labelId = React.useId();
  const { type, options } = item;
  const spec = SPECS[type];
  const written = !spec.glyph && !(type === 'status' && options.status === 'emoji');
  return (
    <>
      <Choice
        label="Size"
        value={options.size}
        options={[
          ['big', 'Big'],
          ['small', 'Small'],
          ['custom', 'Custom'],
        ]}
        onChange={(size) => change({ size: size as Options['size'] })}
      />
      {options.size === 'custom' && (
        <Range label="" value={options.px} {...CUSTOM} unit="px" onChange={(px) => change({ px })} />
      )}
      {written && (
        <>
          <Choice
            label="Weight"
            value={options.weight}
            options={[
              ['400', 'Regular'],
              ['700', 'Bold'],
              ['900', 'Black'],
            ]}
            onChange={(weight) => change({ weight: weight as Options['weight'] })}
          />
          <ColorField value={options.color} change={change} />
        </>
      )}
      {type === 'button' && (
        <>
          <Choice
            label="Show"
            value={options.face}
            options={[
              ['icon', 'Icon'],
              ['text', 'Text'],
              ['both', 'Both'],
            ]}
            onChange={(face) => change({ face: face as Options['face'] })}
          />
          {options.face !== 'text' && (
            <Row label="Icon">
              <div className="slick-header-editor__icons">
                {ICONS.map((icon) => (
                  <button
                    key={icon}
                    type="button"
                    className="c-button-unstyled slick-header-editor__tool"
                    aria-label={icon}
                    aria-pressed={options.icon === icon}
                    onClick={() => change({ icon })}
                  >
                    <SvgIcon name={icon} size={16} />
                  </button>
                ))}
              </div>
            </Row>
          )}
          <Row label={options.face === 'icon' ? 'Tooltip' : 'Label'} htmlFor={labelId}>
            <input
              id={labelId}
              type="text"
              maxLength={60}
              placeholder={actionName(options.action, options.text, plugins)}
              value={options.label}
              onChange={(event) => change({ label: event.currentTarget.value })}
            />
          </Row>
        </>
      )}
      {type !== 'separator' && type !== 'button' && (
        <Choice
          label="Around it"
          value={options.wrap}
          options={[
            ['none', 'None'],
            ['paren', '( )'],
            ['custom', 'Custom'],
          ]}
          onChange={(wrap) => change({ wrap: wrap as Options['wrap'] })}
        />
      )}
      {type !== 'separator' && type !== 'button' && options.wrap === 'custom' && (
        <Row label="">
          <div className="slick-header-editor__pair">
            {(['before', 'after'] as const).map((side) => (
              <input
                key={side}
                type="text"
                maxLength={20}
                aria-label={side === 'before' ? 'Text before' : 'Text after'}
                placeholder={side === 'before' ? 'Before' : 'After'}
                value={options[side]}
                onChange={(event) => change({ [side]: event.currentTarget.value })}
              />
            ))}
          </div>
        </Row>
      )}
    </>
  );
}

// ---- panels ----------------------------------------------------------------

function Crumb({ name, onBack }: { name: string; onBack: () => void }) {
  return (
    <div className="slick-header-editor__crumb">
      <button type="button" className="c-button-unstyled" onClick={onBack}>
        Whole header
      </button>
      <span aria-hidden="true">/</span>
      <b>{name}</b>
    </div>
  );
}

function ItemPanel({
  host,
  layout,
  item,
  facts,
  select,
  open,
}: {
  host: EditorHost;
  layout: Layout;
  item: Item;
  facts: Facts;
  select: Select;
  open: (view: View) => void;
}) {
  const { SvgIcon } = host.api.elements;
  const plugins = host.plugins.use();
  const context: EditorContext = { celebrations: !!host.api.redux.useReduxState(celebrationsOn) };
  const spec = SPECS[item.type];
  const { items } = layout;
  const index = items.indexOf(item);
  const change: Change = (options) =>
    host.change({
      ...layout,
      items: items.map((other) => (other === item ? { ...item, options: { ...item.options, ...options } } : other)),
    });
  const fields = spec.fields.filter((field) => {
    if (field.kind === 'toggle') return !field.when || field.when(item.options, context);
    return !field.when || field.when(item.options);
  });
  const plain = item.type === 'separator' || item.type === 'push';
  const remove = () => {
    host.change({ ...layout, items: items.filter((other) => other !== item) });
    select((items[index + 1] ?? items[index - 1])?.id, true);
  };
  return (
    <>
      <div className="slick-header-editor__top">
        <div>
          <Crumb name={spec.name} onBack={() => open('header')} />
          <p>{describe(item, reasons(layout, facts).get(item.id))}</p>
        </div>
        <div className="slick-header-editor__tools">
          <button
            type="button"
            className="c-button-unstyled slick-header-editor__tool"
            aria-label="Move left"
            title="Move left"
            disabled={index === 0}
            onClick={() => host.change({ ...layout, items: moveItem(items, item.id, index - 1) })}
          >
            <SvgIcon name="arrow-left" size={16} />
          </button>
          <button
            type="button"
            className="c-button-unstyled slick-header-editor__tool"
            aria-label="Move right"
            title="Move right"
            disabled={index === items.length - 1}
            onClick={() => host.change({ ...layout, items: moveItem(items, item.id, index + 1) })}
          >
            <SvgIcon name="arrow-right" size={16} />
          </button>
          <button
            type="button"
            className="c-button-unstyled slick-header-editor__tool slick-header-editor__tool--remove"
            aria-label="Remove"
            title="Remove"
            onClick={remove}
          >
            <SvgIcon name="trash" size={16} />
          </button>
        </div>
      </div>
      {item.type !== 'push' && (
        <div className="slick-header-editor__columns">
          <div>
            {fields.map((field) => (
              <FieldControl key={field.key} field={field} options={item.options} plugins={plugins} change={change} />
            ))}
            {spec.clickable && (
              <Choice
                label="On click"
                value={item.options.click}
                options={[
                  ['none', 'Nothing'],
                  ['profile', 'Open profile'],
                ]}
                onChange={(click) => change({ click: click as Options['click'] })}
              />
            )}
            {!plain && (
              <>
                <Toggle
                  label="Only show when hovering the message"
                  value={item.options.onHover}
                  onChange={(onHover) => change({ onHover })}
                />
                <Toggle
                  label="Hide on my own messages"
                  value={item.options.notMine}
                  onChange={(notMine) => change({ notMine })}
                />
              </>
            )}
          </div>
          <div>
            <LookControls host={host} item={item} change={change} />
          </div>
        </div>
      )}
    </>
  );
}

function AddPanel({
  host,
  layout,
  facts,
  select,
  open,
}: {
  host: EditorHost;
  layout: Layout;
  facts: Facts;
  select: Select;
  open: (view: View) => void;
}) {
  const now = Date.now();
  const add = (type: ItemType) => {
    const item = makeItem(nextId(layout.items), type);
    host.change({ ...layout, items: [...layout.items, item] });
    select(item.id, true);
  };
  const full = layout.items.length >= MAX_ITEMS;
  return (
    <>
      <div className="slick-header-editor__top">
        <Crumb name="Add something" onBack={() => open('header')} />
      </div>
      <div className="slick-header-editor__gallery">
        {GROUPS.map((group, index) => (
          <div key={group}>
            <h4>{group}</h4>
            {(Object.keys(SPECS) as ItemType[])
              .filter((type) => SPECS[type].group === index)
              .map((type) => {
                const used = !REPEATABLE.has(type) && layout.items.some((item) => item.type === type);
                const preview = previewOf(makeItem(0, type, { wrap: 'none' }), facts, now);
                const hint =
                  GALLERY_HINTS[type] ??
                  (type === 'presence' ? 'Active or away' : type === 'status' ? 'Emoji, text or both' : preview.text);
                return (
                  <button
                    key={type}
                    type="button"
                    className="c-button-unstyled"
                    disabled={used || full}
                    onClick={() => add(type)}
                  >
                    <b>{SPECS[type].name}</b>
                    <span>{used ? 'Already added' : hint}</span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </>
  );
}

function HeaderPanel({ host, layout, facts }: { host: EditorHost; layout: Layout; facts: Facts }) {
  const example: Facts = {
    ...facts,
    shownName: 'Sam',
    fullName: 'Sam Rivera',
    pronouns: 'they/them',
    statusEmoji: 'palm_tree',
    viewerZone: 'UTC',
    zone: 'Asia/Tokyo',
  };
  return (
    <>
      <div className="slick-header-editor__presets">
        {PRESETS.map((preset) => {
          return (
            <button
              key={preset.name}
              type="button"
              className="c-button-unstyled"
              onClick={() => host.change({ ...layout, items: preset.items })}
            >
              <span>{preset.name}</span>
              <span className="slick-header-editor__preset" style={{ columnGap: layout.gap }}>
                {preset.items
                  .filter((item) => item.type !== 'badges')
                  .map((item) => (
                    <span key={item.id} className={`slick-header-editor__item--${item.type}`}>
                      <Face host={host} item={item} layout={layout} facts={example} />
                    </span>
                  ))}
              </span>
            </button>
          );
        })}
      </div>
      <details className="slick-header-editor__sizing">
        <summary>Size and spacing</summary>
        <div className="slick-header-editor__columns">
          <div>
            <Range
              label="Big"
              value={layout.big}
              {...BIG}
              unit="px"
              onChange={(big) => host.change({ ...layout, big })}
            />
            <Range
              label="Small"
              value={layout.small}
              {...SMALL}
              unit="px"
              onChange={(small) => host.change({ ...layout, small })}
            />
          </div>
          <div>
            <Range
              label="Spacing"
              value={layout.gap}
              {...GAP}
              unit="px"
              onChange={(gap) => host.change({ ...layout, gap })}
            />
            <Choice
              label="Too long"
              value={layout.fit}
              options={[
                ['wrap', 'Wrap'],
                ['cut', 'Cut off'],
              ]}
              onChange={(fit) => host.change({ ...layout, fit: fit as Layout['fit'] })}
            />
          </div>
        </div>
        <button
          type="button"
          className="c-button-unstyled slick-header-editor__reset"
          onClick={() => host.change({ ...DEFAULT_LAYOUT, items: layout.items })}
        >
          Reset size and spacing
        </button>
      </details>
      <p className="slick-header-editor__note">
        {layout.items.length
          ? 'While this is on, User Pronouns and Local Time don’t add anything to messages. Add Pronouns or Local time here instead.'
          : 'With nothing in it, messages keep Slack’s own header.'}
      </p>
    </>
  );
}

export function HeaderEditor({ host }: { host: EditorHost }) {
  const layout = host.layout.use();
  const facts = useFacts(host.api);
  const { Avatar } = host.api.elements;
  const [view, open] = React.useState<View>('header');
  const [selected, setSelected] = React.useState<number>();
  const card = React.useRef<HTMLDivElement>(null);
  const caret = React.useRef<HTMLDivElement>(null);
  const refocus = React.useRef(false);
  const item = layout.items.find((other) => other.id === selected);
  const shown: View = view === 'item' && !item ? 'header' : view;

  const select: Select = (id, focus) => {
    setSelected(id);
    if (focus) refocus.current = true;
    open(id === undefined ? 'add' : 'item');
  };

  React.useEffect(() => host.discover(), [host]);

  const point = React.useCallback(() => {
    const target = card.current?.querySelector('.slick-header-editor__item--selected, .slick-header-editor__add--open');
    if (!caret.current || !card.current) return;
    caret.current.hidden = !target;
    if (!target) return;
    const box = target.getBoundingClientRect();
    caret.current.style.left = `${box.left + box.width / 2 - card.current.getBoundingClientRect().left}px`;
  }, []);
  React.useLayoutEffect(point);
  React.useEffect(() => {
    if (!card.current) return;
    const observer = new ResizeObserver(point);
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [point]);

  return (
    <div ref={card} className="slick-header-editor">
      <div
        className="slick-header-editor__stage"
        onClick={(event) => {
          if (!(event.target as Element).closest('button')) open('header');
        }}
      >
        <Avatar userId={facts.id} size={36} isInteractive={false} showCard={false} />
        <div>
          <ExampleHeader
            host={host}
            layout={layout}
            facts={facts}
            view={shown}
            selected={selected}
            refocus={refocus}
            select={select}
            open={open}
            onMove={point}
          />
          <div className="slick-header-editor__text">
            Click anything in this header to change it, or drag it somewhere else.
          </div>
        </div>
      </div>
      <div className={`slick-header-editor__panel slick-header-editor__panel--${shown}`}>
        <div ref={caret} className="slick-header-editor__caret" />
        {shown === 'item' && item && (
          <ItemPanel key={item.id} host={host} layout={layout} item={item} facts={facts} select={select} open={open} />
        )}
        {shown === 'add' && <AddPanel host={host} layout={layout} facts={facts} select={select} open={open} />}
        {shown === 'header' && <HeaderPanel host={host} layout={layout} facts={facts} />}
      </div>
    </div>
  );
}

export const EDITOR_CSS = `
.slick-header-editor {
  container-type: inline-size; font-size: 13px; line-height: 18px; color: var(--dt_color-content-pry);
  --line: var(--dt_color-otl-ter); --line-strong: var(--dt_color-otl-sec); --quiet: var(--dt_color-content-sec);
  --accent: var(--dt_color-content-hgl-1, #1264a3); --field: var(--dt_color-base-pry);
}
.slick-header-editor__stage { display: flex; gap: 8px; padding: 24px 20px 26px; }
.slick-header-editor__stage > :last-child { flex: 1; min-width: 0; }
.slick-header-editor__text { font-size: 15px; line-height: 22px; }
.slick-header-editor__row { display: flex; flex-wrap: wrap; align-items: baseline; min-height: 22px; row-gap: 2px; }
.slick-header-editor__row--cut { flex-wrap: nowrap; }
.slick-header-editor__item {
  position: relative; flex: 0 6 auto; min-width: 0; line-height: 22px; cursor: grab; touch-action: none;
  user-select: none; -webkit-user-select: none;
}
.slick-header-editor__item::after {
  content: ''; position: absolute; inset: -1px -3px; border-radius: 5px; pointer-events: none;
}
.slick-header-editor__item:hover::after { box-shadow: 0 0 0 1px var(--line-strong); }
.slick-header-editor__item--sample .slick-header-editor__face { opacity: 0.5; }
.slick-header-editor__item--sample::after { border: 1px dashed var(--line-strong); }
.slick-header-editor__item--selected::after,
.slick-header-editor__item:focus-visible::after {
  border: 0; box-shadow: 0 0 0 2px var(--accent) !important;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.slick-header-editor__item:focus-visible { outline: none; box-shadow: none; }
.slick-header-editor__item--dragging { z-index: 2; cursor: grabbing; }
.slick-header-editor__item--push { flex: 1 1 24px; align-self: center; height: 20px; }
.slick-header-editor__line {
  display: block; height: 1px; margin-top: 10px;
  background: repeating-linear-gradient(90deg, var(--line-strong) 0 4px, transparent 4px 8px);
}
.slick-header-editor__face {
  display: block; line-height: 22px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.slick-header-editor__face :is(.c-emoji, .c-emoji img) { width: 1.2em; height: 1.2em; vertical-align: -0.2em; }
.slick-header-editor__face .slick-headers__button { min-width: 0; height: 18px; vertical-align: -4px; background: none; }
.slick-header-editor__dot {
  display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: var(--dt_color-content-success, #2bac76);
}
.slick-header-editor__badges { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 400; vertical-align: top; height: 22px; }
.slick-header-editor__badges .c-app_badge { margin: 0; }
.slick-header-editor__add {
  flex: none; align-self: center; display: grid; place-items: center; width: 20px; height: 20px; margin-left: 6px;
  border: 1px dashed var(--line-strong); border-radius: 6px; color: var(--quiet);
}
.slick-header-editor__add:hover, .slick-header-editor__add--open { border: 1px solid var(--accent); color: var(--accent); }
.slick-header-editor__panel {
  position: relative; min-height: 340px; padding: 16px 20px 20px; border-top: 1px solid var(--line);
  background: var(--dt_color-base-sec);
}
.slick-header-editor__panel--header { min-height: 0; }
.slick-header-editor__sizing summary { padding: 6px 0; font-weight: 700; cursor: pointer; }
.slick-header-editor__reset { margin-top: 6px; color: var(--accent); }
.slick-header-editor__reset:hover { text-decoration: underline; }
.slick-header-editor__caret {
  position: absolute; top: -7px; width: 12px; height: 12px; margin-left: -6px; transform: rotate(45deg);
  border: 1px solid var(--line); border-right: 0; border-bottom: 0; background: var(--dt_color-base-sec);
}
.slick-header-editor__top { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.slick-header-editor__top > :first-child { flex: 1; min-width: 0; }
.slick-header-editor__top p { max-width: 62ch; margin: 2px 0 0; color: var(--quiet); }
.slick-header-editor__crumb { display: flex; align-items: center; gap: 6px; font-size: 15px; line-height: 22px; color: var(--quiet); }
.slick-header-editor__crumb b { font-weight: 900; color: var(--dt_color-content-pry); }
.slick-header-editor__crumb button { color: var(--accent); }
.slick-header-editor__crumb button:hover { text-decoration: underline; }
.slick-header-editor__tools, .slick-header-editor__icons { display: flex; gap: 4px; }
.slick-header-editor__tool {
  display: grid; place-items: center; width: 28px; height: 28px; border: 1px solid var(--line-strong);
  border-radius: 6px; background: var(--field); color: var(--quiet);
}
.slick-header-editor__tool:hover:not(:disabled) { color: var(--dt_color-content-pry); }
.slick-header-editor__tool:disabled { opacity: 0.4; cursor: default; }
.slick-header-editor__tool[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
.slick-header-editor__tool--remove:hover { border-color: currentColor; color: var(--dt_color-content-imp, #e01e5a) !important; }
.slick-header-editor__columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 4px 28px; }
.slick-header-editor__field { display: grid; grid-template-columns: 62px minmax(0, 1fr); align-items: center; gap: 12px; min-height: 40px; }
.slick-header-editor__field--toggle { grid-template-columns: minmax(0, 1fr) auto; }
.slick-header-editor label { margin: 0; font-size: 13px; font-weight: 400; }
.slick-header-editor__stack { display: grid; gap: 6px; padding: 6px 0; }
.slick-header-editor :is(select, input[type='text']) {
  width: 100%; height: 30px; margin: 0; padding: 0 8px; border: 1px solid var(--line-strong); border-radius: 6px;
  background: var(--field); color: inherit; font-size: 13px;
}
.slick-header-editor__choice { display: flex; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--field); overflow: hidden; }
.slick-header-editor__choice button { flex: 1 1 auto; min-width: 0; height: 28px; padding: 0 6px; text-align: center; white-space: nowrap; color: var(--quiet); font-size: 13px; }
.slick-header-editor__choice button + button { border-left: 1px solid var(--line); }
.slick-header-editor__choice button:hover { color: var(--dt_color-content-pry); }
.slick-header-editor__choice button[aria-pressed='true'] { background: var(--dt_color-base-inv-hgl-1, #1264a3); color: #fff; font-weight: 700; }
.slick-header-editor__range { display: grid; grid-template-columns: minmax(0, 1fr) 40px; align-items: center; gap: 8px; }
.slick-header-editor__range input { width: 100%; margin: 0; accent-color: var(--accent); }
.slick-header-editor__range output { color: var(--quiet); text-align: right; font-variant-numeric: tabular-nums; }
.slick-header-editor__pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.slick-header-editor__colors { display: flex; gap: 8px; }
.slick-header-editor__color { position: relative; width: 22px; height: 22px; border: 1px solid var(--line-strong); border-radius: 50%; cursor: pointer; }
.slick-header-editor__color:is([aria-pressed='true'], [data-chosen]) { outline: 2px solid var(--accent); outline-offset: 2px; }
.slick-header-editor__color--custom { overflow: hidden; background: conic-gradient(#e01e5a, #ecb22e, #2eb67d, #36c5f0, #e01e5a); }
.slick-header-editor__color--custom input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.slick-header-editor__tokens { display: flex; flex-wrap: wrap; gap: 4px; }
.slick-header-editor__tokens button { height: 22px; padding: 0 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--field); color: var(--quiet); font-size: 12px; }
.slick-header-editor__tokens button:hover { border-color: var(--line-strong); color: var(--dt_color-content-pry); }
.slick-header-editor__gallery { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px 8px; margin: 0 -8px; }
.slick-header-editor__gallery h4 { margin: 0 8px 4px; font-size: 13px; font-weight: 400; line-height: 18px; color: var(--quiet); }
.slick-header-editor__gallery button { display: block; width: 100%; padding: 6px 8px; border-radius: 6px; text-align: left; line-height: 18px; font-size: 13px; }
.slick-header-editor__gallery button:hover:not(:disabled) { background: var(--dt_color-base-pry-hover, rgba(127, 127, 127, 0.12)); }
.slick-header-editor__gallery button:disabled { opacity: 0.45; cursor: default; }
.slick-header-editor__gallery :is(b, span) { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.slick-header-editor__gallery span { color: var(--quiet); }
.slick-header-editor__presets { display: grid; gap: 5px; margin-bottom: 8px; }
.slick-header-editor__presets button {
  display: grid; grid-template-columns: 106px minmax(0, 1fr); align-items: center; gap: 12px; min-height: 34px;
  padding: 2px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--field); text-align: left; font-size: 13px;
}
.slick-header-editor__presets button:hover { border-color: var(--line-strong); }
.slick-header-editor__presets button > :first-child { color: var(--quiet); }
.slick-header-editor__preset { display: flex; align-items: baseline; overflow: hidden; }
.slick-header-editor__preset > * { flex-shrink: 6; min-width: 0; }
.slick-header-editor .slick-header-editor__item--display { flex-shrink: 1; }
.slick-header-editor :is(
  .slick-header-editor__item--time, .slick-header-editor__item--badges, .slick-header-editor__item--status,
  .slick-header-editor__item--presence, .slick-header-editor__item--separator, .slick-header-editor__item--button
) { flex-shrink: 0; }
.slick-header-editor__note { margin: 10px 0 0; color: var(--quiet); }
@container (max-width: 520px) {
  .slick-header-editor__stage { padding: 20px 14px 22px; }
  .slick-header-editor__panel { padding: 14px 14px 18px; }
  .slick-header-editor__columns { grid-template-columns: minmax(0, 1fr); }
  .slick-header-editor__gallery { grid-template-columns: 1fr 1fr; }
}
`;
