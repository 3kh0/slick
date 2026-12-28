import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeButtons, withActions } from './toolbar.ts';

const list = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (actions: { id: string }[]) => actions.map(({ id }) => id);
const quote = list('quote');

test('withActions adds after reply in thread, then add reaction, then at the end', () => {
  assert.deepEqual(ids(withActions(list('add_reaction', 'comment', 'share'), quote)), [
    'add_reaction',
    'comment',
    'quote',
    'share',
  ]);
  assert.deepEqual(ids(withActions(list('add_reaction', 'share'), quote)), ['add_reaction', 'quote', 'share']);
  assert.deepEqual(ids(withActions(list('share'), quote)), ['share', 'quote']);
});

test('withActions leaves a list that already has the button alone', () => {
  const actions = list('quote', 'comment');
  assert.equal(withActions(actions, quote), actions);
});

// Slack's inner button array: keys are `<id>_button`.
const children = ['add_reaction_button', 'comment_button', 'share_button'];
const place = (order: string[], rendered = children) =>
  placeButtons(rendered, (key) => key, order, new Map([['quote', 'quote_button']]));

test('placeButtons follows the list order', () => {
  assert.equal(place(['add_reaction', 'comment', 'quote', 'share']).indexOf('quote_button'), 2);
  assert.equal(place(['add_reaction', 'comment', 'share', 'quote']).indexOf('quote_button'), 3);
  assert.equal(place(['quote', 'add_reaction', 'comment']).indexOf('quote_button'), 0);
});

test('placeButtons skips buttons Slack did not render', () => {
  const reply = children.filter((key) => !key.includes('comment'));
  assert.equal(place(['add_reaction', 'comment', 'quote', 'share'], reply).indexOf('quote_button'), 1);
  assert.deepEqual(place(['quote'], []), ['quote_button']);
});

test('placeButtons leaves out buttons missing from the list', () => {
  assert.deepEqual(place(['add_reaction', 'share']), children);
});
