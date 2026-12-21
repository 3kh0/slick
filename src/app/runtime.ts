import { earlyCore } from './coreClaim.ts';

delete (globalThis as Record<PropertyKey, unknown>)[Symbol.for('slick.snappyLate')];
const bridge = earlyCore?.claimed;
if (bridge) {
  void Promise.all([
    import('./bootstrap.ts'),
    import('./slack/react.tsx'),
    import('./slack/redux.ts'),
    import('./slack/webpack.ts'),
  ])
    .then(([{ bootstrap, prepare }, { patchingReady }, { getStore, reduxReady }, { stats }]) => {
      const prepared = prepare(bridge);
      return patchingReady.then(async () => {
        await reduxReady;
        console.log(
          `[slick] React patched, ${stats().modules} modules seen, store ${getStore() ? 'found' : 'not found yet'}`,
        );
        await bootstrap(bridge, prepared);
      });
    })
    .catch((e) => console.error('[slick] bootstrap failed; Slack keeps running:', e));
}
