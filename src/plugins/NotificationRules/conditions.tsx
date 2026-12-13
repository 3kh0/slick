import {
  fields,
  isEntity,
  MAX_DEPTH,
  operations,
  options,
  type Condition,
  type Entity,
  type Field,
  type Group,
} from './rules.ts';
import { Picker, type Directory } from './picker.tsx';
import { IconButton, Select } from './ui.tsx';

const negatives: Record<string, string> = {
  contains: 'does not contain',
  equals: 'does not equal',
  starts: 'does not start with',
  ends: 'does not end with',
  regex: 'does not match regex',
};

function condition(field: Field): Condition {
  const list = options(field);
  return {
    field,
    value: list ? Object.keys(list)[0] : '',
    op: field === 'text' || field === 'channelName' ? 'contains' : undefined,
  };
}

function phrase(item: Condition, lookup: Directory) {
  if (!item.value.trim()) return '';
  const list = options(item.field);
  const op = item.op ? (item.not ? negatives[item.op] : operations[item.op]) : item.not ? 'is not' : 'is';
  const subject = fields[item.field] + ' ' + op + ' ';
  if (list) return subject + (list[item.value] ?? item.value);
  if (!isEntity(item.field)) return subject + '“' + item.value + '”';
  const names = item.value.split(',').map((id) => lookup(item.field as Entity).find((e) => e.id === id)?.name ?? id);
  return subject + (names.length > 2 ? names.slice(0, 2).join(', ') + ' +' + (names.length - 2) : names.join(' or '));
}

/** A one-line, plain-language reading of a rule's conditions; empty until one is filled in. */
export function summarize(group: Group, lookup: Directory): string {
  const parts = group.items
    .map((item) => {
      if (!('items' in item)) return phrase(item, lookup);
      const nested = summarize(item, lookup);
      return nested && item.items.length > 1 ? '(' + nested + ')' : nested;
    })
    .filter(Boolean);
  const join = group.mode === 'all' ? ' and ' : ' or ';
  return parts.length > 2 ? parts[0] + join + (parts.length - 1) + ' more' : parts.join(join);
}

function Row({ item, change, lookup }: { item: Condition; change: (item: Condition) => void; lookup: Directory }) {
  const { field, value, op } = item;
  const list = options(field);
  const edit = (next: string) => change({ ...item, value: next });
  const comparisons: Record<string, string> = {};
  if (op)
    for (const [key, label] of Object.entries(operations)) {
      comparisons[key] = label;
      comparisons['!' + key] = negatives[key];
    }
  else Object.assign(comparisons, list ? { is: 'is', '!is': 'is not' } : { is: 'is any of', '!is': 'is none of' });
  return (
    <>
      <Select label="Field" value={field} options={fields} change={(next) => change(condition(next as Field))} />
      <Select
        label="Comparison"
        value={(item.not ? '!' : '') + (op ?? 'is')}
        options={comparisons}
        change={(raw) =>
          change({ ...item, not: raw.startsWith('!'), op: op && (raw.replace('!', '') as Condition['op']) })
        }
      />
      {list ? (
        <Select label={fields[field]} value={value} options={list} change={edit} />
      ) : isEntity(field) ? (
        <Picker key={field} lookup={lookup} field={field} value={value} change={edit} multiple />
      ) : (
        <input
          className="c-input_text nr-value"
          aria-label="Match text"
          value={value}
          onChange={(e) => edit(e.target.value)}
          placeholder={op === 'regex' ? 'RE2 pattern' : 'Text'}
        />
      )}
    </>
  );
}

export function Conditions({
  group,
  change,
  lookup,
  depth = 0,
}: {
  group: Group;
  change: (group: Group) => void;
  lookup: Directory;
  depth?: number;
}) {
  const { items } = group;
  function update(index: number, item?: Group | Condition) {
    const next = items.slice();
    if (item) next[index] = item;
    else next.splice(index, 1);
    change({ ...group, items: next });
  }
  return (
    <div className={depth ? 'nr-conditions nr-nested' : 'nr-conditions'}>
      {items.length > 1 && (
        <div className="nr-row nr-mode">
          Match
          <Select
            label="Match conditions"
            value={group.mode}
            options={{ all: 'all', any: 'any' }}
            change={(mode) => change({ ...group, mode: mode as Group['mode'] })}
          />
          of these
        </div>
      )}
      {items.map((item, index) => (
        <div className="nr-condition" key={index}>
          {'items' in item ? (
            <Conditions lookup={lookup} depth={depth + 1} group={item} change={(next) => update(index, next)} />
          ) : (
            <Row lookup={lookup} item={item} change={(next) => update(index, next)} />
          )}
          {items.length > 1 && (
            <IconButton
              icon="close"
              label={'items' in item ? 'Remove group' : 'Remove condition'}
              onClick={() => update(index)}
            />
          )}
        </div>
      ))}
      <div className="nr-row">
        <button
          type="button"
          className="c-button-unstyled nr-link"
          onClick={() => update(items.length, condition('text'))}
        >
          + Add condition
        </button>
        {depth < MAX_DEPTH && (
          <button
            type="button"
            className="c-button-unstyled nr-link"
            onClick={() =>
              update(items.length, { mode: group.mode === 'all' ? 'any' : 'all', items: [condition('text')] })
            }
          >
            + Add group
          </button>
        )}
      </div>
    </div>
  );
}
