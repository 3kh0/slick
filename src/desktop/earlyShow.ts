// Slack creates its main window hidden and shows it once the page has loaded. Show it as soon as it
// exists instead, in Slack's own background colour, unless Slack would start hidden or full screen.

import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

export type EarlyShow = 'show' | 'maximize' | null;

const record = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};

/** What Slack last saved about its main window. Slack keeps a user's own choices apart from its defaults. */
function savedSettings(profile: string): Record<string, any> | null {
  const file = path.join(profile, 'storage', 'root-state.json');
  try {
    const settings = record(record(JSON.parse(fs.readFileSync(file, 'utf8'))).settings);
    return { ...settings, ...record(settings.userChoices) };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null;
  }
}

export function isMainWindow(options: BrowserWindowConstructorOptions): boolean {
  return (
    options.show === false &&
    !options.parent &&
    !options.transparent &&
    path.basename(options.webPreferences?.preload ?? '') === 'preload.bundle.js'
  );
}

export function earlyShow(profile: string, atLogin: boolean): EarlyShow {
  // Slack may start hidden at login. Whether it does also depends on admin policy, so leave that to Slack.
  if (atLogin) return null;
  const settings = savedSettings(profile);
  if (!settings) return null;
  const { fullScreen, maximized } = record(settings.mainWindowSettings);
  if (fullScreen) return null;
  return maximized ? 'maximize' : 'show';
}

export function showEarly(window: BrowserWindow, how: EarlyShow): void {
  if (!how) return;
  // Slack restores the window's place in the same turn it creates it.
  setImmediate(() => {
    if (window.isDestroyed() || window.isVisible()) return;
    if (how === 'maximize') window.maximize();
    window.show();
  });
}
