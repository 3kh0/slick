import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SlackMember } from '$slick';
import { IgnoredSenders } from './ignored.ts';

const bot = { profile: { api_app_id: 'A123', bot_id: 'B123' } };

test('bot events wait for shared lookups while direct matches and people stay synchronous', async () => {
  const lookup = Promise.withResolvers<SlackMember>();
  let calls = 0;
  const ignored = new IgnoredSenders(() => {
    calls++;
    return lookup.promise;
  });
  ignored.set(new Set(['U123', 'B456']));
  assert.equal(ignored.matches(['U123']), true);
  assert.equal(ignored.matches(['B456']), true);
  assert.equal(ignored.matches(['U456']), false);
  const app = ignored.matches(['A123']);
  const other = ignored.matches(['B789']);
  assert.ok(app instanceof Promise);
  lookup.resolve(bot);
  assert.equal(await app, true);
  assert.equal(await other, false);
  ignored.set(new Set(['U123', 'U456']));
  assert.equal(ignored.matches(['B123']), true);
  assert.equal(calls, 2);
  ignored.set(new Set());
  assert.equal(ignored.matches(['B123']), false);
});

test('a removed sender cannot overwrite a new lookup when the old one completes', async () => {
  const first = Promise.withResolvers<SlackMember>();
  let calls = 0;
  const ignored = new IgnoredSenders(() =>
    ++calls === 1 ? first.promise : Promise.resolve({ profile: { bot_id: 'B456' } }),
  );
  ignored.set(new Set(['U123']));
  const earlier = ignored.matches(['A123']);
  ignored.set(new Set());
  ignored.set(new Set(['U123']));
  assert.equal(await ignored.matches(['B456']), true);
  first.resolve(bot);
  assert.equal(await earlier, true);
  assert.equal(ignored.matches(['A123']), false);
});

test('a failed member lookup can be retried on the next bot event', async () => {
  let calls = 0;
  const ignored = new IgnoredSenders(async () => {
    if (++calls === 1) throw Error('offline');
    return bot;
  });
  ignored.set(new Set(['U123']));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await ignored.matches(['A123']), true);
  assert.equal(calls, 2);
});
