import assert from 'node:assert/strict';
import test from 'node:test';
import type { ConsoleEntry, DevEvent } from './devState.ts';
import { changeOutcome, parseSince, selectLogs } from './devQuery.ts';

test('parseSince reads durations and ISO times', () => {
  const now = Date.parse('2026-01-01T00:10:00Z');
  assert.equal(parseSince('90s', now), now - 90_000);
  assert.equal(parseSince('5m', now), now - 300_000);
  assert.equal(parseSince('2026-01-01T00:00:00Z', now), Date.parse('2026-01-01T00:00:00Z'));
  assert.throws(() => parseSince('yesterday', now), /can't read/);
});

const entry = (level: string, text: string, t = '2026-01-01T00:00:00Z'): ConsoleEntry => ({ t, level, text });

test('selectLogs shows problems and Slick lines by default', () => {
  const entries = [
    entry('log', '[slick] started LocalTime'),
    entry('info', 'Slack chatter'),
    entry('error', 'boom'),
    entry('exception', 'TypeError: x'),
    entry('warning', 'careful', '2026-01-01T00:05:00Z'),
  ];
  assert.deepEqual(
    selectLogs(entries, {}).map((e) => e.text),
    ['[slick] started LocalTime', 'boom', 'TypeError: x', 'careful'],
  );
  assert.equal(selectLogs(entries, { all: true }).length, 5);
  assert.deepEqual(
    selectLogs(entries, { errors: true }).map((e) => e.level),
    ['error', 'exception', 'warning'],
  );
  assert.deepEqual(
    selectLogs(entries, { since: Date.parse('2026-01-01T00:01:00Z') }).map((e) => e.text),
    ['careful'],
  );
  assert.ok(selectLogs(entries, { all: true }).some((e) => e.text === 'Slack chatter'));
});

let clock = 0;
const ev = (type: string, data: Record<string, unknown> = {}): DevEvent => ({
  t: new Date(Date.parse('2026-01-01T00:00:00Z') + ++clock * 1000).toISOString(),
  type,
  ...data,
});

test('changeOutcome follows a hot reload to every plugin it sent', () => {
  const events = [ev('ready'), ev('change'), ev('hot-sent', { plugins: ['A', 'B'] }), ev('hot', { plugin: 'A' })];
  assert.deepEqual(changeOutcome(events, 0), { status: 'pending' });
  events.push(ev('hot', { plugin: 'B' }));
  assert.deepEqual(changeOutcome(events, 0), { status: 'pending' }, 'slick.js is still the old build');
  events.push(ev('rebuilt'));
  assert.deepEqual(changeOutcome(events, 0), { status: 'applied', how: 'hot reload' });
});

test('changeOutcome waits for Slick to load after a reload or restart', () => {
  const stale = ev('ready');
  const events = [ev('change'), stale, ev('restart'), ev('launch'), ev('not-ready')];
  assert.deepEqual(changeOutcome(events, 0), { status: 'pending' });
  events.push(ev('ready'));
  assert.deepEqual(changeOutcome(events, 0), { status: 'applied', how: 'restart' });
});

test('changeOutcome reports failures and uses the newest change', () => {
  const events = [ev('change'), ev('build-failed', { message: 'Expected ";"' })];
  assert.deepEqual(changeOutcome(events, 0), { status: 'failed', message: 'Expected ";"' });
  events.push(ev('change'), ev('reload-sent'), ev('not-ready'), ev('ready'));
  assert.deepEqual(changeOutcome(events, 0), { status: 'applied', how: 'reload' });
});

test('changeOutcome ignores changes before the window', () => {
  const events = [ev('change'), ev('reload-sent'), ev('ready')];
  assert.deepEqual(changeOutcome(events, Date.parse(events[2].t) + 1), { status: 'none' });
});

test('changeOutcome reports an unapplied change behind an edit that needed no rebuild', () => {
  const failed = [ev('change'), ev('build-failed', { message: 'bad' }), ev('change-ignored')];
  assert.deepEqual(changeOutcome(failed, Date.parse(failed[2].t)), { status: 'failed', message: 'bad' });
  const applied = [ev('change'), ev('reload-sent'), ev('ready'), ev('change-ignored')];
  assert.deepEqual(changeOutcome(applied, Date.parse(applied[3].t)), { status: 'ignored' });
});

test('changeOutcome settles when a second edit lands during a restart', () => {
  const events = [ev('change'), ev('restart'), ev('change'), ev('restart'), ev('launch'), ev('ready')];
  assert.deepEqual(changeOutcome(events, 0), { status: 'applied', how: 'restart' });
});

test('changeOutcome says when the only edit needed no rebuild', () => {
  assert.deepEqual(changeOutcome([ev('change-ignored')], 0), { status: 'ignored' });
  assert.deepEqual(changeOutcome([ev('change'), ev('change-ignored')], 0), { status: 'pending' });
});
