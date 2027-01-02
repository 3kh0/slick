import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import type { MainCtx } from '../../shared/main.ts';

const shortcuts = new Map([
  ['CommandOrControl+Shift+Space', 'slick_ctrl_shift_space'],
  ['CommandOrControl+Shift+M', 'slick_ctrl_shift_m'],
  ['Alt+Shift+M', 'slick_alt_shift_m'],
]);

export function watchShortcut(
  input: Readable,
  send: (phase: string, time?: number, label?: string) => void,
  failed: () => void,
) {
  const lines = createInterface({ input });
  let stopped = false;
  let ready = false;
  let down = false;
  function stop() {
    stopped = true;
    lines.close();
  }
  function lost() {
    if (stopped) return;
    stop();
    if (down) send('cancel');
    failed();
  }
  lines.on('line', (line) => {
    if (stopped) return;
    if (line === 'ready' || line.startsWith('ready ')) {
      ready = true;
      const label = line
        .slice(6)
        .replace(/^Press (?=<)/, '')
        .replace(/<(\w+)>/g, '$1+');
      send('ready', undefined, label);
    } else if (line === 'cancel' && down) {
      down = false;
      send('cancel');
    } else if (ready) {
      const match = /^(down|up) (\d+)$/.exec(line);
      if (!match || down === (match[1] === 'down')) return;
      down = !down;
      send(match[1], Number(match[2]));
    }
  });
  lines.once('error', lost);
  lines.once('close', lost);
  return { stop, lost };
}

const windows = process.platform === 'win32';

/** A helper process that reports when the shortcut goes down and up, which Electron's globalShortcut can't. */
export function nativeShortcut(ctx: MainCtx, owner: Electron.WebContents, key: string, failed: () => void) {
  const id = shortcuts.get(key);
  if (!id) throw new Error('Invalid shortcut');
  const name = windows ? 'HuddleShortcut.exe' : 'HuddleShortcut';
  const bundled = path.join(path.dirname(process.execPath), 'resources', name);
  const helper = existsSync(bundled) ? bundled : path.resolve(import.meta.dirname, '..', name);
  // An XWayland grab would only work while another X11 client has focus.
  const wayland = !windows && (process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY);
  const args = windows ? [id] : [wayland ? 'wayland' : 'x11', id];
  const child = spawn(helper, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  function send(phase: string, time?: number, label?: string) {
    if (!owner.isDestroyed()) ctx.emitTo(owner, 'muteShortcut', { key, phase, label, time });
  }
  const reader = watchShortcut(child.stdout, send, () => {
    send('unavailable', undefined, wayland ? 'wayland' : undefined);
    failed();
  });
  child.once('error', reader.lost);
  return () => {
    reader.stop();
    child.kill();
  };
}
