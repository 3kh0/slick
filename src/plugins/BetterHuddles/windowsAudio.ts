import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { MainCtx } from '../../shared/main.ts';

let capture: { sender: Electron.WebContents; key: string; close: () => void } | undefined;

export function stopWindowsAudio(sender?: Electron.WebContents, key?: unknown) {
  if (capture && (!sender || (sender === capture.sender && capture.key === key))) capture.close();
}

export function startWindowsAudio(ctx: MainCtx, sender: Electron.WebContents, key: string, id: string) {
  if (process.platform !== 'win32' || capture || sender.isDestroyed() || ctx.settings.shareAudio !== true) return;
  const target = id.startsWith('screen:') ? '0' : /^window:([1-9]\d*):/.exec(id)?.[1];
  if (!target) return;
  const bundled = path.join(path.dirname(process.execPath), 'resources', 'HuddleAudio.exe');
  const helper = existsSync(bundled) ? bundled : path.resolve(import.meta.dirname, '..', 'HuddleAudio.exe');
  if (!existsSync(helper)) return;
  return new Promise<number | undefined>((resolve) => {
    const child = spawn(helper, [String(process.pid), target], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let ready = false;
    const timer = setTimeout(close, 6000);
    function close() {
      if (capture?.close !== close) return;
      capture = undefined;
      clearTimeout(timer);
      sender.off('destroyed', close);
      sender.off('render-process-gone', close);
      sender.off('did-navigate', close);
      child.kill();
      resolve(undefined);
      if (ready && !sender.isDestroyed()) ctx.emitTo(sender, 'shareAudioEnded:' + key, null);
    }
    capture = { sender, key, close };
    sender.once('destroyed', close);
    sender.once('render-process-gone', close);
    sender.once('did-navigate', close);
    child.once('error', close);
    child.once('exit', close);
    child.stdout.on('error', close);
    let tail: Buffer = Buffer.alloc(0);
    child.stdout.on('data', (chunk: Buffer) => {
      if (capture?.close !== close) return;
      if (!ready) {
        if (chunk[0] !== 1) return close();
        ready = true;
        clearTimeout(timer);
        resolve(48000);
        chunk = chunk.subarray(1);
      }
      const bytes = tail.length ? Buffer.concat([tail, chunk]) : chunk;
      const end = bytes.length - (bytes.length % 4);
      tail = bytes.subarray(end);
      if (end && ctx.settings.shareAudio === true) ctx.emitTo(sender, 'shareAudio:' + key, bytes.subarray(0, end));
    });
  });
}
