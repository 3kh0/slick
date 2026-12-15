import { patchExportFunction } from './webpack.ts';
import { refresh } from './redux.ts';

// Slack disables the share button once two remote peers are sharing, and its click handler checks
// the same count. Lifting the limit wraps that count, so it has to be patched as Slack's module loads.
let screenshareLimitLifts = 0;
patchExportFunction('getRemotePeersWithScreenshareEnabledCount', (original) => (...args) => {
  const count = original(...args);
  return screenshareLimitLifts && typeof count === 'number' ? Math.min(count, 1) : count;
});

/** Lets you share your screen in a huddle that already has two shares. Returns a disposer. */
export function liftScreenshareLimit(): () => void {
  screenshareLimitLifts++;
  refresh();
  let lifted = true;
  return () => {
    if (!lifted) return;
    lifted = false;
    screenshareLimitLifts--;
    refresh();
  };
}

export const huddlesReady = (async () => ({ liftScreenshareLimit }))();

export type HuddlesAPI = Awaited<typeof huddlesReady>;
