import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { copyInstalledProfile, keepInCopy, profileInUse } from './devProfile.ts';

test('keepInCopy keeps sign-in state and Slick settings', () => {
  for (const rel of [
    'profile/Cookies',
    'profile/Local State',
    'profile/Local Storage/leveldb/000003.log',
    'profile/IndexedDB/https_app.slack.com_0.indexeddb.leveldb/CURRENT',
    'profile/Service Worker/Database/CURRENT',
    'slick/settings.json',
    'slick/secrets/AccountSwitcher',
    'slick/storage/plugin:MessageLogger/data',
    'Cookies',
  ]) {
    assert.equal(keepInCopy(rel), true, rel);
  }
});

test('keepInCopy drops caches, logs, locks and installed code updates', () => {
  for (const rel of [
    'SingletonLock',
    'profile/SingletonSocket',
    'profile/Local Storage/leveldb/LOCK',
    'profile/Cache',
    'profile/Code Cache/js/index',
    'profile/Service Worker/CacheStorage',
    'profile/logs/browser.log',
    'slick/code',
    'slick/boot.log',
    'slick/account-switcher.log.1',
    'slick/update-check.json',
    'slick/slack-staging',
    'GPUCache',
    String.raw`profile\Cache\Cache_Data`,
  ]) {
    assert.equal(keepInCopy(rel), false, rel);
  }
});

test('copyInstalledProfile replaces the dev profile with a filtered copy', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-profile-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const src = path.join(tmp, 'installed');
  const dest = path.join(tmp, 'dev');
  const write = (file: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
  };
  write(path.join(src, 'profile/Cookies'));
  write(path.join(src, 'profile/Cache/data'));
  write(path.join(src, 'slick/settings.json'));
  write(path.join(src, 'slick/code/state.json'));
  write(path.join(dest, 'profile/Stale'));

  copyInstalledProfile(dest, src);

  assert.ok(fs.existsSync(path.join(dest, 'profile/Cookies')));
  assert.ok(fs.existsSync(path.join(dest, 'slick/settings.json')));
  assert.ok(!fs.existsSync(path.join(dest, 'profile/Cache')));
  assert.ok(!fs.existsSync(path.join(dest, 'slick/code')));
  assert.ok(!fs.existsSync(path.join(dest, 'profile/Stale')));
});

test('copyInstalledProfile refuses while a dev app holds the profile', { skip: process.platform === 'win32' }, (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-profile-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const src = path.join(tmp, 'installed');
  const dest = path.join(tmp, 'dev');
  fs.mkdirSync(src);
  fs.mkdirSync(dest);
  fs.symlinkSync(`host-${process.pid}`, path.join(dest, 'SingletonLock'));

  assert.throws(() => copyInstalledProfile(dest, src), /still running/);
  assert.ok(fs.existsSync(path.join(dest)));
});

test('profileInUse on Windows treats an openable or missing lockfile as free', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-profile-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  assert.equal(profileInUse(tmp, 'win32'), false);
  fs.writeFileSync(path.join(tmp, 'lockfile'), '');
  assert.equal(profileInUse(tmp, 'win32'), false);
});
