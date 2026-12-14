import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createFocusSync, filterDirectory, publishProfiles, readSelection } from './macFilter.ts';
import { applySchedule, chooseProfile, coerceState, newProfile, type FocusState } from './rules.ts';

async function scratch(t: TestContext) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'slick-filter-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('only a packaged filter can select a local or team-specific directory', async (t) => {
  const root = await scratch(t);
  const exe = path.join(root, 'Contents/MacOS/Slick');
  const dir = path.join(root, 'Contents/Extensions/FocusFilter.appex/Contents/Resources');
  const marker = path.join(dir, 'group.txt');
  assert.equal(await filterDirectory(exe, root), null);
  await mkdir(dir, { recursive: true });
  await writeFile(marker, 'local');
  assert.equal(await filterDirectory(exe, root), path.join(root, 'Library/Application Support/Slick/FocusFilter'));
  await writeFile(marker, 'ABCDE12345.dev.slick.focus');
  assert.equal(
    await filterDirectory(exe, root),
    path.join(root, 'Library/Group Containers/ABCDE12345.dev.slick.focus'),
  );
  await writeFile(marker, '../elsewhere');
  assert.equal(await filterDirectory(exe, root), null);
});

test('the native picker sees only names and stable IDs, including renames and removals', async (t) => {
  const dir = await scratch(t);
  const profile = newProfile('Work');
  profile.status.text = 'private';
  const catalog = async () => JSON.parse(await readFile(path.join(dir, 'profiles.json'), 'utf8'));
  for (const name of ['Work', 'New name']) {
    await publishProfiles(dir, JSON.stringify({ profiles: [{ ...profile, name }], active: profile.id }));
    assert.deepEqual(await catalog(), [{ id: profile.id, name }]);
  }
  await publishProfiles(dir, null);
  assert.deepEqual(await catalog(), []);
});

const selection = { id: 'mac', revision: 'first' };
test('the extension can start, end and restore a Focus without a running renderer', async (t) => {
  const dir = await scratch(t);
  const set = (value: unknown) => writeFile(path.join(dir, 'active.json'), JSON.stringify(value));
  assert.equal(await readSelection(dir), null);
  await set(selection);
  assert.deepEqual(await readSelection(dir), selection);
  await set({ id: '', revision: 'end' });
  assert.equal(await readSelection(dir), null);
  await set({ id: 12 });
  await assert.rejects(readSelection(dir));
});

const monday = (hour: number) => new Date(2026, 11, 14, hour);
const initial = (): FocusState => ({
  profiles: [
    { ...newProfile(), id: 'mac' },
    { ...newProfile(), id: 'work', schedule: [{ days: [1], start: '09:00', end: '17:00' }] },
  ],
  active: null,
  scheduled: null,
});

test('macOS wins during a Focus and the current schedule resumes at its end', () => {
  const active = applySchedule(initial(), monday(8), selection);
  assert.equal(active.active, 'mac');
  const working = applySchedule(active, monday(10));
  assert.equal(working.scheduled, 'work');
  assert.equal(working.active, 'mac');
  assert.equal(applySchedule(working, monday(10), null).active, 'work');
  assert.equal(applySchedule(working, monday(18), null).active, null);
  assert.equal(applySchedule(initial(), monday(8), { ...selection, id: 'deleted' }).active, null);
});

test('manual switches, including Off, survive reload, schedule boundaries and Focus ending', () => {
  for (const id of ['work', 'mac', null]) {
    const active = applySchedule(initial(), monday(8), selection);
    const stored = coerceState(chooseProfile(active, id));
    const working = applySchedule(stored, monday(10), selection);
    assert.equal(working.active, id);
    assert.equal(applySchedule(working, monday(10), null).active, id);
    const again = applySchedule(working, monday(10), { ...selection, revision: 'second' });
    assert.equal(again.active, 'mac');
    assert.equal(again.macFocus?.manual, undefined);
  }
});

test('deleting the profile mapped to a running Focus releases its schedule override', () => {
  const state = applySchedule(initial(), monday(10), selection);
  const profiles = state.profiles.filter((p) => p.id !== selection.id);
  const removed = coerceState({ ...state, profiles });
  assert.equal(removed.active, 'work');
  assert.equal(removed.macFocus, undefined);
  assert.equal(coerceState({ ...chooseProfile(state, null), profiles }).active, null);
});

test('concurrent windows commit one transition and preserve edits across a direct Focus switch', async (t) => {
  const dir = await scratch(t);
  const state = initial();
  state.profiles[1]!.schedule = [];
  let saved = JSON.stringify(state);
  let changes = 0;
  const { run } = createFocusSync(dir, {
    storage: {
      read: async () => saved,
      async write(_key, json) {
        saved = json;
        return true;
      },
    },
    emit: () => changes++,
    log: assert.fail,
  });
  const select = (id: string) =>
    writeFile(path.join(dir, 'active.json'), JSON.stringify({ id, revision: id || 'end' }));
  await select('mac');
  const windows = await Promise.all(Array.from({ length: 10 }, () => run()));
  assert.equal(changes, 1);
  assert.ok(windows.every(({ json }) => JSON.parse(json).active === 'mac'));
  const rename = (json: string) => {
    const edit = JSON.parse(json);
    edit.profiles[0].name = 'Renamed';
    return JSON.stringify(edit);
  };
  const stale = windows[0]!.json;
  await select('work');
  const [conflict] = await Promise.all([run(stale, rename(stale)), run()]);
  assert.equal(conflict.conflict, true);
  assert.equal(JSON.parse(conflict.json).active, 'work');
  const retry = await run(conflict.json, rename(conflict.json));
  assert.equal(retry.conflict, false);
  assert.equal(JSON.parse(saved).active, 'work');
  assert.equal(JSON.parse(saved).profiles[0].name, 'Renamed');
  assert.equal(JSON.parse(await readFile(path.join(dir, 'profiles.json'), 'utf8'))[0].name, 'Renamed');
  await select('');
  await run();
  assert.equal(JSON.parse(saved).active, null);
  assert.equal(changes, 4);
});

test('syncing survives a container that cannot be written yet and shares profiles once it can', async (t) => {
  const root = await scratch(t);
  const blocker = path.join(root, 'container');
  await writeFile(blocker, '');
  const dir = path.join(blocker, 'filter');
  const saved = JSON.stringify({ profiles: [{ ...newProfile('Work'), id: 'work' }], active: null, scheduled: null });
  const logged: unknown[] = [];
  const { run } = createFocusSync(dir, {
    storage: { read: async () => saved, write: async () => true },
    emit: () => {},
    log: (...args) => logged.push(args),
  });
  for (let i = 0; i < 3; i++) assert.equal(JSON.parse((await run()).json).profiles[0].id, 'work');
  assert.equal(logged.length, 2);
  await rm(blocker);
  await run();
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'profiles.json'), 'utf8')), [{ id: 'work', name: 'Work' }]);
});
