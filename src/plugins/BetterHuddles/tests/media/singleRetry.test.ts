// Against Chime's real controller, so an SDK update that changes its private parts fails here.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, mock } from 'node:test';
import FullJitterBackoff from 'amazon-chime-sdk-js/build/backoff/FullJitterBackoff.js';
import DefaultReconnectController from 'amazon-chime-sdk-js/build/reconnectcontroller/DefaultReconnectController.js';
import { cjsDefault } from '../../media/cjsDefault.ts';
import { singleRetry, type ReconnectController } from '../../media/singleRetry.ts';

const Backoff = cjsDefault(FullJitterBackoff);
const Controller = cjsDefault(DefaultReconnectController);
const retryNow = singleRetry(Controller.prototype as unknown as ReconnectController);

let controller: DefaultReconnectController;
let calls: string[];
const ask = (name: string) =>
  controller.retryWithBackoff(
    () => calls.push(name),
    () => calls.push(`cancelled ${name}`),
  );

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  controller = new Controller(120_000, new Backoff(1000, 0, 0));
  calls = [];
});
afterEach(() => mock.timers.reset());

it('reconnects once however many times Chime asks while waiting', () => {
  assert.equal(ask('first'), true);
  assert.equal(ask('second'), true);
  mock.timers.tick(10_000);
  assert.deepEqual(calls, ['first']);
  ask('later');
  mock.timers.tick(10_000);
  assert.deepEqual(calls, ['first', 'later']);
});

it('can stop waiting, once', () => {
  ask('first');
  retryNow();
  assert.deepEqual(calls, ['first']);
  retryNow();
  mock.timers.tick(10_000);
  assert.deepEqual(calls, ['first']);
});

it('leaves a cancelled or given up reconnect alone', () => {
  ask('first');
  controller.cancel();
  retryNow();
  assert.deepEqual(calls, ['cancelled first']);
  assert.equal(ask('second'), false);
  controller.reset();
  ask('third');
  controller.disableReconnect();
  assert.equal(ask('fourth'), false);
});
