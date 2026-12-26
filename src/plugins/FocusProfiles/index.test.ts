import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { Store } from '../../app/store.ts';
import { coerceState, newProfile, type FocusState } from './rules.ts';

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  banner: { js: 'const React = { createContext: () => ({}) };' },
});
const { default: FocusProfiles } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

function fixture(isStartup = true, showOnStartup = true) {
  const work = newProfile('Work');
  work.status.enabled = true;
  const other = newProfile('Other');
  const saved: FocusState = { profiles: [work, other], active: work.id, scheduled: null };
  const calls: string[] = [];
  const patch = () => () => {};
  const api = {
    isStartup,
    isActive: () => true,
    storage: {
      get: async (key: string) => (key === 'state' ? saved : null),
      set: async (key: string, value: FocusState) => {
        if (key === 'state') Object.assign(saved, value);
        return true;
      },
    },
    members: { getCurrentMemberId: () => 'U1', getCachedMember: () => null },
    userAPI: async (method: string) => calls.push(method),
    redux: { patchState: patch, patchSlice: patch, refresh() {} },
  };
  const plugin = new FocusProfiles(api, { showOnStartup });
  plugin.store = new Store(coerceState(null));
  return { plugin, saved, calls, work, other, storage: api.storage };
}

test('startup defers the saved profile and status until a choice, including on sync', async () => {
  const { plugin, saved, calls, work } = fixture();
  await plugin.pull();
  plugin.tick();
  work.name = 'Updated';
  await plugin.pull();
  await plugin.statusQueue;
  assert.equal(plugin.active, undefined);
  assert.deepEqual(calls, []);
  assert.equal(saved.active, work.id);

  plugin.setActive(null);
  await plugin.saving;
  await plugin.statusQueue;
  assert.equal(saved.active, null);
  assert.deepEqual(calls, []);
  plugin.setActive(work.id);
  await plugin.statusQueue;
  assert.equal(plugin.active.id, work.id);
  assert.deepEqual(calls, ['users.profile.set']);
});

test('choosing a different profile at startup only applies that profile', async () => {
  const { plugin, saved, calls, other } = fixture();
  await plugin.pull();
  plugin.setActive(other.id);
  await plugin.saving;
  await plugin.statusQueue;
  assert.equal(saved.active, other.id);
  assert.equal(plugin.active.id, other.id);
  assert.deepEqual(calls, []);
});

test('empty profiles skip the picker', async () => {
  const { plugin, saved } = fixture();
  saved.profiles = [];
  await plugin.pull();
  assert.equal(plugin.choosing, false);
});

test('later plugin starts and the disabled setting skip the picker', async () => {
  for (const { plugin, work } of [fixture(false), fixture(true, false)]) {
    await plugin.pull();
    assert.equal(plugin.active.id, work.id);
  }
});

test('if the picker never opens, resume the latest profile after five seconds without a manual selection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warn = t.mock.method(console, 'warn', () => {});
  const { plugin, calls, saved, work, other, storage } = fixture();
  const write = t.mock.method(storage, 'set');
  saved.active = other.id;
  await plugin.pull();
  t.mock.timers.tick(4_999);
  saved.active = work.id;
  await plugin.pull();
  assert.equal(plugin.active, undefined);
  t.mock.timers.tick(1);
  await plugin.statusQueue;
  assert.equal(plugin.active.id, work.id);
  assert.deepEqual(calls, ['users.profile.set']);
  assert.equal(
    write.mock.calls.some(({ arguments: args }) => args[0] === 'state'),
    false,
  );
  assert.equal(warn.mock.callCount(), 1);
});

test('an open picker waits for the user indefinitely', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { plugin, calls } = fixture();
  await plugin.pull();
  t.mock.timers.tick(4_999);
  plugin.switcherContext.pickerOpened();
  t.mock.timers.tick(60_000);
  await plugin.statusQueue;
  assert.equal(plugin.choosing, true);
  assert.equal(plugin.active, undefined);
  assert.deepEqual(calls, []);
});

test('stopping while waiting for the picker cancels the fallback', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warn = t.mock.method(console, 'warn', () => {});
  const { plugin, calls } = fixture();
  await plugin.pull();
  await plugin.stop();
  t.mock.timers.tick(5_000);
  await plugin.statusQueue;
  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(calls, []);
});
