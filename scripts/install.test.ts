import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const source = fs.readFileSync(new URL('../install.sh', import.meta.url), 'utf8');
const step = /^step "Installing \$APP"\n[\s\S]*?^rm -rf "\$BACKUP"$/m.exec(source)?.[0];

function install(t: test.TestContext, before: (app: string) => void, staged = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-install-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const app = path.join(home, 'Applications', 'Slick.app');
  const stage = path.join(home, 'stage', 'Slick.app');
  fs.mkdirSync(path.dirname(app));
  before(app);
  if (staged) write(stage, 'new');
  const inode = () => fs.statSync(app, { throwIfNoEntry: false })?.ino;
  const previous = inode();
  assert.ok(step, 'install.sh has no "Installing" step');
  const script = `set -euo pipefail\nstep() { :; }\ndie() { exit 1; }\n${step}`;
  const { status } = spawnSync('/bin/bash', ['-c', script], {
    env: { ...process.env, HOME: home, APP: app, STAGED_APP: stage },
  });
  const version = fs.readFileSync(path.join(app, 'Contents', 'version'), 'utf8');
  return { status, version, sameFolder: previous === inode(), entries: fs.readdirSync(app) };
}

function write(app: string, version: string) {
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'version'), version);
}

const mac = { skip: process.platform !== 'darwin' };
const entries = ['Contents'];

test('reinstalling keeps the same Slick.app folder', mac, (t) => {
  const result = install(t, (app) => write(app, 'old'));
  assert.deepEqual(result, { status: 0, version: 'new', sameFolder: true, entries });
});

test('reinstalling repairs a Slick.app without Contents in place', mac, (t) => {
  const result = install(t, (app) => fs.mkdirSync(app));
  assert.deepEqual(result, { status: 0, version: 'new', sameFolder: true, entries });
});

test('a first install moves the whole app into place', mac, (t) => {
  const result = install(t, () => {});
  assert.deepEqual(result, { status: 0, version: 'new', sameFolder: false, entries });
});

test('a failed reinstall restores the previous version', mac, (t) => {
  const result = install(t, (app) => write(app, 'old'), false);
  assert.deepEqual(result, { status: 1, version: 'old', sameFolder: true, entries });
});
