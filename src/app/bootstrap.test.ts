import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const STUBS: Record<string, string> = {
  'slick:plugins': 'export default {};',
  './api/css.ts': `export const setStyle = (css, key) => log.push('style:' + key + ':' + css);
    export const raiseStyle = (key) => log.push('raise:' + key);`,
  './bootStyles.ts': 'export const rememberBootStyle = () => {};',
  './hot.ts': 'export const installHot = () => {};',
  './pluginManager.ts': `export const readUserPlugins = async () => { log.push('read plugins'); return 'reads'; };
    export class PluginManager {
      async loadUserPlugins(reads) { log.push('load:' + (await reads)); }
      adoptUserPlugins() {} async reconcile() { log.push('reconcile'); } startAutoUpdate() {} info() { return []; }
    }`,
  './settings.tsx': 'export const addSettingsTab = async () => {};',
  './updateButton.ts': 'export const installUpdateButton = () => {};',
  './theme.ts': `export const installTheme = (config) => log.push('theme:' + config.theme);`,
  './whatsNew.tsx': 'export const showWhatsNew = async () => {};',
};

const bundle = await build({
  entryPoints: ['src/app/bootstrap.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Boot',
  define: { __SLICK_LOADER__: '"electron"' },
  plugins: [
    {
      name: 'stubs',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path }) =>
          Object.hasOwn(STUBS, path) ? { path, namespace: 'stub' } : undefined,
        );
        builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: STUBS[path], loader: 'js' }));
      },
    },
  ],
});

function fixture(head: object | null = {}) {
  const log: string[] = [];
  const document = { head };
  const context = createContext({ log, document, console: { ...console, log() {} } });
  runInContext(bundle.outputFiles[0]!.text, context);
  const bridge = {
    safeMode: false,
    readSettings: async () => '{"theme":"amoled"}',
    readUserCss: async () => 'css',
    onSettingsChange() {},
    onUserCssChange() {},
  };
  return { log, document, bridge, Boot: context.Boot };
}

test('styles and stored plugins load before Slack’s React, and styles are raised above Slack’s afterwards', async () => {
  const { log, bridge, Boot } = fixture();
  const prepared = Boot.prepare(bridge);
  await prepared.config;
  assert.deepEqual(log, ['read plugins', 'theme:amoled', 'style:user:css']);
  await Boot.bootstrap(bridge, prepared);
  assert.deepEqual(log.slice(3), ['raise:theme', 'raise:user', 'load:reads', 'reconcile']);
});

test('without a head yet, bootstrap installs the styles', async () => {
  const { log, document, bridge, Boot } = fixture(null);
  const prepared = Boot.prepare(bridge);
  await prepared.config;
  assert.deepEqual(log, ['read plugins']);
  document.head = {};
  await Boot.bootstrap(bridge, prepared);
  assert.deepEqual(log.slice(1, 3), ['theme:amoled', 'style:user:css']);
});
