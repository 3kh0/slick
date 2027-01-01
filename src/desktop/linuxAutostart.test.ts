import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { autostartEntry, redirectSlackAutostart } from './linuxAutostart.ts';

function setup(t: TestContext, env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-autostart-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'autostart'));
  fs.mkdirSync(path.join(dir, 'applications'));
  const nodeFs = { ...fs };
  redirectSlackAutostart(nodeFs, { XDG_DATA_HOME: dir, XDG_DATA_DIRS: dir, ...env }, '/opt/slick/slick');
  return { dir, nodeFs, link: path.join(dir, 'autostart', 'slack.desktop') };
}

test('Slack’s login entry points at the installed Slick entry', (t) => {
  const { dir, nodeFs, link } = setup(t);
  const slick = path.join(dir, 'applications', 'dev.slick.Slick.desktop');
  fs.writeFileSync(slick, 'slick');
  nodeFs.symlinkSync('/usr/share/applications/slack.desktop', link);
  assert.equal(fs.readlinkSync(link), slick);
});

test('without an installed entry, Slick writes one for itself', (t) => {
  const { nodeFs, link } = setup(t);
  nodeFs.symlinkSync('/usr/share/applications/slack.desktop', link);
  assert.equal(fs.readFileSync(link, 'utf8'), autostartEntry('/opt/slick/slick'));
  assert.throws(() => nodeFs.symlinkSync('/usr/share/applications/slack.desktop', link), { code: 'EEXIST' });
});

test('an AppImage starts itself', (t) => {
  const { dir, nodeFs, link } = setup(t, { APPIMAGE: '/home/me/Slick.AppImage' });
  fs.writeFileSync(path.join(dir, 'applications', 'dev.slick.Slick.desktop'), 'slick');
  nodeFs.symlinkSync('/usr/share/applications/slack.desktop', link);
  assert.match(fs.readFileSync(link, 'utf8'), /^Exec="\/home\/me\/Slick\.AppImage"$/m);
});

test('other symlinks are left alone', (t) => {
  const { dir, nodeFs } = setup(t);
  const link = path.join(dir, 'autostart', 'other.desktop');
  nodeFs.symlinkSync('/usr/share/applications/slack.desktop', link);
  assert.equal(fs.readlinkSync(link), '/usr/share/applications/slack.desktop');
});
