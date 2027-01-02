import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { screen } from 'electron';
import type { MainCtx } from '../../shared/main.ts';

type Share = {
  sender: Electron.WebContents;
  key: string;
  source: { id: string; displayId: string };
  overlay?: Electron.BrowserWindow;
  close: () => void;
};

let share: Share | undefined;

export function forgetWindowsShare(sender?: Electron.WebContents, key?: unknown) {
  if (share && (!sender || (share.sender === sender && share.key === key))) share.close();
}

export function rememberWindowsShare(sender: Electron.WebContents, key: string, source: Share['source']) {
  forgetWindowsShare();
  if (sender.isDestroyed()) return;
  function close() {
    const overlay = share?.overlay;
    share = undefined;
    sender.off('destroyed', close);
    sender.off('render-process-gone', close);
    sender.off('did-navigate', close);
    if (overlay && !overlay.isDestroyed()) overlay.close();
  }
  share = { sender, key, source, close };
  sender.once('destroyed', close);
  sender.once('render-process-gone', close);
  sender.once('did-navigate', close);
}

export function showWindowsInk(
  ctx: MainCtx,
  sender: Electron.WebContents,
  window: Electron.BrowserWindow,
  active: boolean,
) {
  const current = share;
  if (!current || current.sender !== sender || (current.overlay && current.overlay !== window)) return false;
  window.setIgnoreMouseEvents(!active);
  if (current.overlay) return true;
  const { id, displayId } = current.source;
  window.setContentProtection(true);
  window.setAlwaysOnTop(true, 'floating');
  const place = (bounds: Electron.Rectangle) => {
    if (window.isDestroyed()) return;
    window.setBounds(bounds);
    if (!window.isVisible()) window.showInactive();
  };
  let stop: () => void;
  if (id.startsWith('screen:')) {
    const display = () => screen.getAllDisplays().find((d) => String(d.id) === displayId);
    const selected = display();
    if (!selected) return false;
    const sync = () => {
      const next = display();
      if (next) place(next.bounds);
      else if (!window.isDestroyed()) window.close();
    };
    screen.on('display-metrics-changed', sync);
    screen.on('display-removed', sync);
    stop = () => {
      screen.off('display-metrics-changed', sync);
      screen.off('display-removed', sync);
    };
    place(selected.bounds);
  } else {
    const target = /^window:([1-9]\d*):/.exec(id)?.[1];
    const bundled = path.join(path.dirname(process.execPath), 'resources', 'HuddleInk.exe');
    const helper = existsSync(bundled) ? bundled : path.resolve(import.meta.dirname, '..', 'HuddleInk.exe');
    if (!target || !existsSync(helper)) return false;
    const child = spawn(helper, [target], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const lines = createInterface({ input: child.stdout });
    const close = () => {
      if (!window.isDestroyed()) window.close();
    };
    child.once('error', close);
    child.once('exit', close);
    lines.on('error', close);
    lines.on('line', (line) => {
      if (window.isDestroyed() || current.overlay !== window) return;
      if (line === 'hidden') return window.hide();
      const [x, y, width, height] = line.split(' ').map(Number);
      if (![x, y, width, height].every(Number.isSafeInteger) || width <= 0 || height <= 0) return close();
      place(screen.screenToDipRect(null, { x, y, width, height }));
    });
    stop = () => {
      lines.close();
      child.kill();
    };
  }
  current.overlay = window;
  const off = ctx.onSettingsChange((settings) => {
    if (!settings.allowDrawing && !window.isDestroyed()) window.close();
  });
  window.once('closed', () => {
    current.overlay = undefined;
    off();
    stop();
  });
  return true;
}
