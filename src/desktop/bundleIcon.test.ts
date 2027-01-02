import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ownsBundleIcon, savedIcon, syncBundleIcon } from './bundleIconState.ts';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-bundle-icon-'));
  const f = { dir, icon: null as Buffer | null, writes: 0, resets: 0 };
  const deps = {
    setIcon: async (_bundle: string, file?: string) => {
      if (file) f.writes++;
      else f.resets++;
      f.icon = file ? Buffer.concat([Buffer.from('rsrc'), fs.readFileSync(file)]) : null;
    },
    readIcon: () => f.icon,
  };
  const sync = (png: string | null) => syncBundleIcon('/Slick.app', png === null ? null : Buffer.from(png), dir, deps);
  return { f, deps, sync };
}

test('takes off the icon Slick set', async () => {
  const { f, sync } = fixture();
  await sync('a');
  await sync('a');
  await sync(null);
  assert.deepEqual([f.writes, f.resets, f.icon], [1, 1, null]);
  assert.equal(fs.existsSync(savedIcon(f.dir)), false);
});

test('leaves an icon the user chose in Finder afterwards', async () => {
  const { f, deps, sync } = fixture();
  await sync('a');
  f.icon = Buffer.from('mine');
  assert.equal(ownsBundleIcon('/Slick.app', f.dir, deps.readIcon), false);
  await sync('a');
  await sync(null);
  assert.deepEqual([f.writes, f.resets, f.icon?.toString()], [1, 0, 'mine']);
  assert.equal(fs.existsSync(savedIcon(f.dir)), false);
});

test('puts the icon back after an update drops it', async () => {
  const { f, sync } = fixture();
  await sync('a');
  f.icon = null;
  await sync('a');
  assert.equal(f.writes, 2);
});

test('does nothing when Slick never set one', async () => {
  const { f, sync } = fixture();
  f.icon = Buffer.from('mine');
  await sync(null);
  assert.deepEqual([f.writes, f.resets], [0, 0]);
});
