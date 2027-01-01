import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  arrange,
  DEFAULT_LAYOUT,
  type Item,
  type ItemType,
  makeItem,
  MAX_ITEMS,
  moveItem,
  nextId,
  type Options,
  parseLayout,
  PRESETS,
  serializeLayout,
  withAppTag,
} from './layout.ts';

const items = (...types: (ItemType | [ItemType, Partial<Options>])[]): Item[] =>
  types.map((type, index) =>
    Array.isArray(type) ? makeItem(index + 1, type[0], type[1]) : makeItem(index + 1, type as ItemType),
  );
const types = (list: Item[]) => list.map((item) => item.type);
const showing = (list: Item[], hidden: ItemType[] = []) => [
  ...arrange(list, (item) => !hidden.includes(item.type)).values(),
];

test('new layouts start with Slack’s header and every preset keeps its items in order', () => {
  const slack = ['display', 'status', 'badges', 'time'];
  assert.deepEqual(types(parseLayout('').items), slack);
  for (const preset of PRESETS)
    assert.deepEqual(
      types(preset.items).filter((type) => slack.includes(type)),
      slack,
    );
  assert.deepEqual(
    PRESETS.map((preset) => types(preset.items).filter((type) => !slack.includes(type))),
    [[], ['full'], ['pronouns'], ['separator', 'localTime']],
  );
});

test('saved custom layouts keep their items and sizing when the default changes', () => {
  const layout = {
    big: 16,
    small: 11,
    gap: 8,
    fit: 'cut' as const,
    items: items('full', 'username', 'badges', 'time'),
  };
  assert.deepEqual(parseLayout(serializeLayout(layout)), layout);
});

test('a layout survives being saved and read back', () => {
  for (const preset of PRESETS) {
    const layout = { ...DEFAULT_LAYOUT, big: 20, fit: 'cut' as const, items: preset.items };
    assert.deepEqual(parseLayout(serializeLayout(layout)), layout);
  }
});

test('only changes from the defaults are saved', () => {
  const layout = { ...DEFAULT_LAYOUT, items: items('display', ['title', { max: 40 }]) };
  assert.deepEqual(JSON.parse(serializeLayout(layout)).items, [{ type: 'display' }, { type: 'title', max: 40 }]);
});

test('unreadable layouts fall back to the default, and an empty one stays empty', () => {
  for (const text of ['', 'nope', 'null', '[]', '{"items":{}}', undefined, 7])
    assert.equal(parseLayout(text), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout('{"items":[]}').items, []);
});

test('unknown items and bad options are dropped', () => {
  const layout = parseLayout(
    JSON.stringify({
      big: 900,
      small: 'x',
      fit: 'sideways',
      items: [
        { type: 'display', color: 'url(https://x.test)', size: 'huge', onHover: 'yes', px: 1e9 },
        { type: 'nonsense' },
        { type: 'constructor' },
        null,
        { type: 'display' },
        { type: 'separator', char: '<b>' },
        { type: 'separator', char: '|' },
      ],
    }),
  );
  assert.deepEqual(types(layout.items), ['display', 'separator', 'separator']);
  const [display, first, second] = layout.items;
  assert.equal(display.options.color, 'normal');
  assert.equal(display.options.size, 'big');
  assert.equal(display.options.onHover, false);
  assert.ok(display.options.px < 100);
  assert.equal(first.options.char, '·');
  assert.equal(second.options.char, '|');
  assert.ok(layout.big < 100);
  assert.equal(layout.small, DEFAULT_LAYOUT.small);
  assert.equal(layout.fit, 'wrap');
});

test('a header holds a limited number of items', () => {
  const many = Array.from({ length: MAX_ITEMS + 5 }, () => ({ type: 'separator' }));
  assert.equal(parseLayout(JSON.stringify({ items: many })).items.length, MAX_ITEMS);
});

test('separators need something on both sides and never double up', () => {
  const list = items('separator', 'display', 'separator', 'pronouns', 'separator', 'title', 'separator');
  assert.deepEqual(showing(list), ['hidden', 'shown', 'shown', 'shown', 'shown', 'shown', 'hidden']);
  assert.deepEqual(showing(list, ['pronouns']), ['hidden', 'shown', 'shown', 'hidden', 'hidden', 'shown', 'hidden']);
  assert.deepEqual(showing(list, ['pronouns', 'title'])[2], 'hidden');
});

test('a separator beside a hover-only item waits for the hover', () => {
  const list = items('display', 'separator', ['pronouns', { onHover: true }], 'separator', 'title');
  assert.deepEqual(showing(list), ['shown', 'shown', 'hover', 'hover', 'shown']);
  assert.deepEqual(showing(list.slice(0, 3)), ['shown', 'hover', 'hover']);
});

test('checking separators never evaluates a header item twice', () => {
  const list = items('display', 'separator', ['button', { onHover: true }], 'separator', 'localTime');
  const checked: ItemType[] = [];
  const states = arrange(list, (item) => {
    checked.push(item.type);
    return true;
  });
  assert.deepEqual(checked, ['display', 'button', 'localTime']);
  assert.deepEqual([...states.values()], ['shown', 'shown', 'hover', 'hover', 'shown']);
});

test('separators do not reach across a push', () => {
  assert.deepEqual(showing(items('display', 'separator', 'push', 'separator', 'time')), [
    'shown',
    'hidden',
    'shown',
    'hidden',
    'shown',
  ]);
});

test('moving an item keeps the rest in order', () => {
  const list = items('display', 'full', 'time');
  assert.deepEqual(types(moveItem(list, 1, 2)), ['full', 'time', 'display']);
  assert.deepEqual(types(moveItem(list, 3, 0)), ['time', 'display', 'full']);
  for (const to of [-1, 0, 3]) assert.equal(moveItem(list, 1, to), list);
  assert.equal(moveItem(list, 99, 0), list);
});

test('new items get an unused id', () => {
  assert.equal(nextId([]), 1);
  assert.equal(nextId(moveItem(items('display', 'full'), 2, 0)), 3);
});

test('app tags return beside the name when Badges is removed', () => {
  const tagged = withAppTag(items('time', 'full', 'display'));
  assert.deepEqual(types(tagged), ['time', 'full', 'badges', 'display']);
  assert.equal(tagged[2].options.app, true);
  assert.equal(tagged[2].options.vip, false);
  assert.deepEqual(types(withAppTag(items('time'))), ['badges', 'time']);
  const kept = items('display', 'badges');
  assert.equal(withAppTag(kept), kept);
});
