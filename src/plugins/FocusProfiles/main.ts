import { type FSWatcher, watch } from 'node:fs';
import { homedir } from 'node:os';
import type { MainCtx, SlickMainPlugin } from '$slick';
import { createFocusSync, filterDirectory, publishProfiles } from './macFilter.ts';
import { id } from './meta.ts';

let sync: ReturnType<typeof createFocusSync> | undefined;
let connect: (() => void) | undefined;

function watchSelection(dir: string, ctx: MainCtx, update: ReturnType<typeof createFocusSync>) {
  let watcher: FSWatcher | undefined;
  return {
    start() {
      if (watcher) return;
      try {
        // The extension atomically replaces active.json, so watch its parent.
        watcher = watch(dir, (_event, name) => {
          if (!name || name === 'active.json') void update.run().catch((error) => ctx.log('Focus sync failed', error));
        });
        watcher.on('error', (error) => {
          ctx.log('Focus watcher failed', error);
          watcher?.close();
          watcher = undefined;
        });
      } catch {
        // Not there yet; the next sync tries again.
      }
    },
    close: () => watcher?.close(),
  };
}

export default {
  id,
  capabilities: [],
  async ready(ctx) {
    if (process.platform !== 'darwin') return;
    const dir = await filterDirectory(process.execPath, homedir());
    if (!dir) return;
    const update = createFocusSync(dir, ctx);
    const selection = watchSelection(dir, ctx, update);
    await update.run().catch((error) => ctx.log('Focus sync failed', error));
    selection.start();
    sync = update;
    connect = selection.start;
    return async () => {
      sync = connect = undefined;
      selection.close();
      await update.drain();
      if (update.published()) await publishProfiles(dir, null).catch(() => {});
    };
  },
  rpc: {
    sync(_ctx, [expected, edit]) {
      connect?.();
      return sync?.run(expected, edit) ?? null;
    },
  },
} satisfies SlickMainPlugin;
