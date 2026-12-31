import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents:
      "export { preloadChannel } from './src/plugins/Snappy/channelBoot.ts'; export { installWebpackHooks } from './src/app/slack/webpack.ts';",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  format: 'iife',
  globalName: 'boot',
});

function fixture(pathname = '/client/T1') {
  const location = { pathname };
  const context = createContext({ location, console, queueMicrotask });
  runInContext(bundle.outputFiles[0].text, context);
  context.boot.installWebpackHooks();
  context.boot.preloadChannel();
  const queue = context.rspackChunkGantryV2;
  const requests: string[] = [];
  const runtime = {
    p: 'https://a.slack-edge.com/',
    u: (name: string) => `async-${name}.abcdef.min.js?cacheKey=sample`,
    e(name: string) {
      requests.push(name);
    },
  };
  queue.push([['slack-kit-gantry-v2-styles'], {}, () => {}]);
  queue[0][2](runtime);
  const factory = runInContext(
    `(function render() {
    function preloadClientAfterReskin(){try{Promise.all([Promise.all([r.e("sidebar"),r.e("client-channel-list-view")]),Promise.all([r.e("client-boot-shared"),r.e("messages"),r.e("client-channel-view")])])}catch{}}
    throw new Error("must not initialize the module")
  })`,
    context,
  );
  const render = () => queue.push([['client-boot-render'], { render: factory }]);
  return { render, location, requests, runtime };
}

test('desktop boot overlaps the workspace and conversation downloads without running factories', async () => {
  const f = fixture();
  await Promise.resolve();
  assert.deepEqual(f.requests.splice(0), ['client-boot-shared', 'client-boot-vendors', 'client-boot-render']);
  f.location.pathname = '/client/T1/C2';
  f.render();
  f.render();
  await Promise.resolve();
  assert.deepEqual(f.requests, ['client-boot-shared', 'messages', 'client-channel-view']);
});

test('missing chunks, workspace switches and non-conversation routes skip speculative loads', async () => {
  const missing = fixture();
  missing.runtime.u = (name) => name + '.javascript';
  const moved = fixture();
  moved.location.pathname = '/client/T2/C3';
  const other = fixture('/client/T1/activity');
  for (const f of [missing, moved, other]) f.render();
  await Promise.resolve();
  for (const f of [missing, moved, other]) assert.deepEqual(f.requests, []);
});

test('failed speculative loads leave the normal runtime available', async () => {
  const f = fixture('/client/T1/D2');
  const load = f.runtime.e;
  let attempts = 0;
  f.runtime.e = (name) => {
    if (name === 'client-channel-view' && ++attempts === 1) throw Error('offline');
    load(name);
  };
  f.render();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(attempts, 1);
  assert.ok(!f.requests.includes('client-channel-view'));
  f.requests.length = 0;
  f.runtime.e('client-channel-view');
  assert.deepEqual(f.requests, ['client-channel-view']);
});
