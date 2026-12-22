import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { earlyShow, isMainWindow, showEarly } from './earlyShow.ts';

function profile(state?: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-early-show-'));
  if (state !== undefined) {
    fs.mkdirSync(path.join(dir, 'storage'));
    fs.writeFileSync(
      path.join(dir, 'storage/root-state.json'),
      typeof state === 'string' ? state : JSON.stringify(state),
    );
  }
  return dir;
}

test('the main window shows early in the state Slack will restore', () => {
  const saved = (mainWindowSettings: object) => ({ settings: { mainWindowSettings } });
  assert.equal(earlyShow(profile(), false), 'show');
  assert.equal(earlyShow(profile(saved({ maximized: false, fullScreen: false })), false), 'show');
  assert.equal(earlyShow(profile(saved({ maximized: true })), false), 'maximize');
  assert.equal(
    earlyShow(profile({ settings: { userChoices: { mainWindowSettings: { maximized: true } } } }), false),
    'maximize',
  );
});

test('login, full screen and unreadable state are left to Slack', () => {
  assert.equal(earlyShow(profile(), true), null);
  assert.equal(earlyShow(profile({ settings: { mainWindowSettings: { fullScreen: true } } }), false), null);
  assert.equal(earlyShow(profile('{broken'), false), null);
});

test('only Slack’s hidden main window qualifies', () => {
  const main = { show: false, webPreferences: { preload: '/slack/dist/preload.bundle.js' } };
  assert.equal(isMainWindow(main), true);
  assert.equal(isMainWindow({ ...main, show: true }), false);
  assert.equal(isMainWindow({ ...main, transparent: true }), false);
  assert.equal(isMainWindow({ show: false, webPreferences: { preload: '/slack/dist/component-preload.js' } }), false);
  assert.equal(isMainWindow({ show: false }), false);
});

test('a window already shown or destroyed is left alone', async () => {
  const calls: string[] = [];
  const window = (visible: boolean, destroyed: boolean) =>
    ({
      isVisible: () => visible,
      isDestroyed: () => destroyed,
      maximize: () => calls.push('maximize'),
      show: () => calls.push('show'),
    }) as unknown as Electron.BrowserWindow;
  showEarly(window(true, false), 'show');
  showEarly(window(false, true), 'show');
  showEarly(window(false, false), null);
  showEarly(window(false, false), 'maximize');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['maximize', 'show']);
});
