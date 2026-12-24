import type { SlickMainPlugin } from '$slick';
import { BrowserWindow } from 'electron';
import { HUDDLE_WINDOW_PREFIX, id } from './meta.ts';

function applyOnTop(window: BrowserWindow, onTop: boolean) {
  if (window.isDestroyed() || !window.webContents.mainFrame.name.startsWith(HUDDLE_WINDOW_PREFIX)) return;
  window.setAlwaysOnTop(onTop);
}

export default {
  id,
  capabilities: [],
  ready(ctx) {
    return ctx.onSettingsChange((settings) => {
      for (const window of BrowserWindow.getAllWindows()) applyOnTop(window, settings.alwaysOnTop === true);
    });
  },
  window(ctx, window) {
    applyOnTop(window, ctx.settings.alwaysOnTop === true);
  },
} satisfies SlickMainPlugin;
