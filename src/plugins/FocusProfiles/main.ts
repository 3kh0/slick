import { watch } from 'node:fs';
import { homedir } from 'node:os';
import type { SlickMainPlugin } from '$slick';
import { createFocusSync, filterDirectory, publishProfiles } from './macFilter.ts';
import { id } from './meta.ts';

let sync: ReturnType<typeof createFocusSync> | undefined;

export default {
  id,
  capabilities: [],
  async ready(ctx) {
    if (process.platform !== 'darwin') return;
    const dir = await filterDirectory(process.execPath, homedir());
    if (!dir) return;
    await publishProfiles(dir, await ctx.storage.read('state'));
    const update = createFocusSync(dir, ctx);
    // The extension atomically replaces active.json, so watch its parent.
    const watcher = watch(dir, (_event, name) => {
      if (!name || name === 'active.json') void update.run().catch((error) => ctx.log('Focus sync failed', error));
    });
    watcher.on('error', (error) => ctx.log('Focus watcher failed', error));
    sync = update;
    return async () => {
      sync = undefined;
      watcher.close();
      await update.drain();
      await publishProfiles(dir, null);
    };
  },
  rpc: {
    sync(_ctx, [expected, edit]) {
      return sync?.run(expected, edit) ?? null;
    },
  },
} satisfies SlickMainPlugin;
