import assert from 'node:assert/strict';
import { it } from 'node:test';
import { endedRoom, isHuddleEndModal, restartBudget } from '../huddleRestart.ts';
import { settings } from '../meta.ts';

it('requires opt-in, the same room and a credible 24-hour end', () => {
  assert.equal(settings.autoRejoin.default, false);
  const read = (end: unknown) =>
    endedRoom({ id: 'R1', has_ended: true, date_start: 1000, date_end: end, thread_root_ts: '123.456' }, 'R1', 'C1');
  assert.equal(read(86999)?.atLimit, false);
  assert.equal(read(87000)?.atLimit, true);
  for (const end of [undefined, null, '87000', NaN, Infinity, -1]) assert.ok(!read(end)?.atLimit);
});

it('limits restarts by room and over a rolling day', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 });
  const allow = restartBudget();
  assert.ok(allow('R1'));
  assert.ok(!allow('R1'));
  assert.ok(allow('R2'));
  assert.ok(allow('R3'));
  assert.ok(!allow('R4'));
  t.mock.timers.tick(86400000);
  assert.ok(allow('R4'));
});

it('matches only Slack’s huddle end notices, including the wrapped modal', () => {
  const modal = (errorCode: string, isJoinError = false) => ({
    name: 'huddle_error_modal',
    element: { props: { children: { props: { errorCode, isJoinError } } } },
  });
  assert.ok(isHuddleEndModal(modal('ChimeMeetingEnded')));
  assert.ok(isHuddleEndModal(modal('HuddleEndedForEveryone')));
  assert.ok(!isHuddleEndModal(modal('ChimeMeetingEnded', true)));
  assert.ok(!isHuddleEndModal(modal('AudioJoinedFromAnotherDevice')));
  assert.ok(!isHuddleEndModal(null));
  assert.ok(!isHuddleEndModal({ ...modal('ChimeMeetingEnded'), name: 'other' }));
});
