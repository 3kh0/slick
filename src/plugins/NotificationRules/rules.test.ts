import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, encode, makeRule, type Condition, type Rule, type Sample, type Trace } from './rules.ts';

const sample: Sample = {
  sender: 'U1',
  channel: 'C2',
  channelName: 'deployments',
  workspace: ['T3'],
  conversation: 'private',
  text: 'Deploy FAILED',
  author: ['bot', 'app'],
  kind: ['reply', 'attachment'],
  mention: ['me'],
};

function rule(action: Rule['action'], ...items: Condition[]): Rule {
  const next = makeRule('U1');
  next.name = 'Example';
  next.action = action;
  if (items.length) next.when.items = items;
  return next;
}

test('exceptions stop lower priority rules and the tester traces disabled and skipped rows', () => {
  const rules = [
    { ...rule('hide'), enabled: false },
    rule('hide', { field: 'channel', value: 'C3' }),
    rule('show', { field: 'sender', value: 'U3,U1' }),
    rule('hide'),
  ];
  const trace: Trace[] = [];
  const evaluate = compile(JSON.parse(encode(rules)));
  assert.deepEqual(evaluate(sample, trace), { action: 'show', silent: false });
  assert.deepEqual(trace, ['Disabled', 'No match', 'Matched', 'Skipped']);
  assert.deepEqual(evaluate(sample), evaluate(sample, []));
  assert.equal(compile(rules.toReversed())(sample).action, 'hide');
  assert.deepEqual(compile([])(sample), { action: 'show', silent: false });
});

test('continuing can add silence or redaction but never undo either', () => {
  const rules = [rule('redact'), rule('private'), rule('redact'), rule('show')].map((entry) => ({
    ...entry,
    stop: false,
  }));
  rules[0].silent = true;
  assert.deepEqual(compile(rules)(sample), { action: 'private', silent: true });
  const trace: Trace[] = [];
  assert.deepEqual(compile([...rules, { ...rule('hide'), stop: false }, rule('show')])(sample, trace), {
    action: 'hide',
    silent: false,
  });
  assert.equal(trace.at(-1), 'Skipped');
});

test('nested conditions combine IDs, labels, mentions and negative text checks', () => {
  const entry = rule(
    'hide',
    { field: 'channel', value: 'C1,C2' },
    { field: 'workspace', value: 'T3' },
    { field: 'conversation', value: 'private' },
    { field: 'text', op: 'contains', value: 'success', not: true },
    { field: 'kind', value: 'reply' },
    { field: 'author', value: 'app' },
    { field: 'mention', value: 'me' },
  );
  entry.when.items.push({
    mode: 'any',
    items: [
      { field: 'channelName', op: 'equals', value: 'other' },
      { field: 'text', op: 'regex', value: '^deploy (failed|started)$' },
    ],
  });
  const evaluate = compile([entry]);
  assert.equal(evaluate(sample).action, 'hide');
  for (const patch of [
    { channel: 'C22' },
    { workspace: ['T1'] },
    { mention: [] },
    { kind: [] },
    { author: ['person'] },
    { text: 'Deploy succeeded' },
    { channelName: 'other', text: 'SUCCESS' },
  ])
    assert.equal(evaluate({ ...sample, ...patch }).action, 'show');
});

test('message-menu defaults constrain both sender and channel and preserve case-insensitive matching', () => {
  const menu = { ...makeRule('U1', 'C2'), name: 'From menu' };
  const evaluate = compile([menu]);
  assert.equal(evaluate(sample).action, 'hide');
  assert.equal(evaluate({ ...sample, sender: 'U2' }).action, 'show');
  assert.equal(evaluate({ ...sample, channel: 'C3' }).action, 'show');
  for (const op of ['contains', 'starts', 'ends', 'equals'] as const) {
    const value = op === 'starts' ? 'DEPLOY' : op === 'equals' ? 'deploy failed' : 'failed';
    assert.equal(compile([rule('hide', { field: 'text', op, value })])(sample).action, 'hide');
  }
});

test('invalid and oversized drafts are rejected before replacing saved rules', () => {
  assert.doesNotThrow(() => encode([{ ...makeRule('U1'), name: '' }]));
  assert.throws(() => encode([makeRule()]), /condition/);
  assert.throws(() => encode([rule('show', { field: 'text', value: '', op: 'contains' })]), /condition/);
  assert.throws(() => encode([rule('show', { field: 'text', op: 'regex', value: '(' })]), /regex/);
  assert.throws(() => encode([rule('show', { field: 'sender', value: 'C1' })]), /sender/);
  assert.throws(() => encode([rule('show', { field: 'mention', value: 'other' })]), /mention/);
  assert.throws(() => encode([rule('show', { field: 'text', op: 'ends', value: 'x'.repeat(65536) })]), /too large/);
  assert.throws(() => compile([{ ...rule('hide'), when: { mode: 'all', items: [] } }]), /group/);
  assert.throws(() => compile(JSON.parse('[null]')), /Rule 1/);
});
