// Plugin discovery and bundling. Renderer halves are statically imported into
// slick.js so they can be toggled without dynamic code evaluation;
// main halves (main.ts) are bundled into the loader, unreachable from the page.

import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { OnResolveResult, Plugin, PluginBuild } from 'esbuild';
import { USERSCRIPT_PLUGINS } from '../../src/userscript/plugins.ts';
import { EXTENSION_PLUGINS } from '../../src/extension/plugins.ts';
import { PLUGINS as PLUGIN_NAMES } from '../../src/plugins/names.generated.ts';
import { PLUGINS, ROOT, SHARED, SRC } from './paths.ts';

export type PluginEntry = { name: string; dir: string; renderer: string; main: string | null };

const RENDERER_NAMES = ['index.tsx', 'index.ts'];

export function discoverPlugins(): PluginEntry[] {
  if (!fs.existsSync(PLUGINS)) return [];

  return fs
    .readdirSync(PLUGINS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => {
      const dir = path.join(PLUGINS, entry.name);
      const renderer = RENDERER_NAMES.map((name) => path.join(dir, name)).find((file) => fs.existsSync(file));
      const mainFile = path.join(dir, 'main.ts');
      return { name: entry.name, dir, renderer: renderer ?? '', main: fs.existsSync(mainFile) ? mainFile : null };
    })
    .filter((entry) => {
      if (entry.renderer) return true;
      console.warn(`[build:plugins] ${entry.name} has no index.ts(x); skipping`);
      return false;
    })
    .toSorted((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

const slickSharedAlias: Plugin = {
  name: 'slick-shared-alias',
  setup(builder) {
    builder.onResolve({ filter: /^\$slick$/ }, () => ({ path: path.join(SHARED, 'Plugin.ts') }));
    chimeMeetingOnly(builder);
  },
};

// The Chime SDK's meeting code reaches its package index from one file, which
// would bundle the SDK's messaging client and the AWS SDK (Node-only, and not
// needed for a huddle). Point that one import at the two exports it uses.
const CHIME_INDEX_IMPORTER = /amazon-chime-sdk-js[\\/]build[\\/]task[\\/]PromoteToPrimaryMeetingTask\.js$/;
const CHIME_BUILD_FILE = /amazon-chime-sdk-js[\\/]build[\\/].*\.js$/;
// The SDK reads webpack's Node-style `global` (`"document" in global`), which
// browsers don't have. A module-local alias fixes those files without putting a
// `global` on Slack's page.
const GLOBAL_REFERENCE = /(?<![\w$.])global(?![\w$])/;
const CHIME_REMOTE_EFFECTS =
  /amazon-chime-sdk-js[\\/]build[\\/](?:backgroundsegmentation[\\/]BackgroundSegmentationVideoFrameProcessor|videofx[\\/]VideoFxProcessor)\.js$/;

function chimeMeetingOnly(builder: PluginBuild) {
  builder.onResolve({ filter: /^\.\.$/ }, (args) =>
    CHIME_INDEX_IMPORTER.test(args.importer)
      ? { path: path.join(SRC, 'plugins', 'BetterHuddles', 'media', 'chimeIndexShim.ts') }
      : undefined,
  );
  builder.onLoad({ filter: CHIME_BUILD_FILE }, async ({ path: file }) => {
    if (CHIME_REMOTE_EFFECTS.test(file)) return { contents: 'exports.default = class {};', loader: 'js' };
    const source = await readFile(file, 'utf8');
    if (!GLOBAL_REFERENCE.test(source)) return undefined;
    return { contents: `var global = globalThis;\n${source}`, loader: 'js' };
  });
}

export type RendererRegistryOptions = {
  targetLoader?: 'electron' | 'extension' | 'userscript';
  /** Explicit selection overrides the target default. Unknown names fail the build. */
  pluginNames?: readonly string[];
};

export { EXTENSION_PLUGINS as EXTENSION_PLUGIN_NAMES };

export function rendererRegistryModule({
  targetLoader = 'electron',
  pluginNames,
}: RendererRegistryOptions = {}): string {
  const all = discoverPlugins();
  if (targetLoader !== 'electron' && all.map((entry) => entry.name).join() !== PLUGIN_NAMES.join()) {
    throw new Error('[build:plugins] src/plugins/names.generated.ts is stale; run `bun run typecheck`');
  }
  const names =
    pluginNames ??
    (targetLoader === 'extension' ? EXTENSION_PLUGINS : targetLoader === 'userscript' ? USERSCRIPT_PLUGINS : undefined);
  if (names) {
    const available = new Set(all.map((entry) => entry.name));
    for (const name of names) {
      if (!available.has(name)) throw new Error(`[build:plugins] unknown renderer plugin: ${name}`);
    }
  }
  const selected = names ? all.filter((entry) => names.includes(entry.name)) : all;
  return [
    ...selected.map((entry, index) => `import p${index} from ${JSON.stringify(entry.renderer)};`),
    'export default {',
    ...selected.map((entry, index) => `  [${JSON.stringify(entry.name)}]: p${index},`),
    '};',
  ].join('\n');
}

/** Bundle constructors in the host graph, sharing its SlickPlugin class identity. */
export function rendererRegistryPlugin(options: RendererRegistryOptions = {}): Plugin {
  return {
    name: 'slick-plugins',
    setup(builder) {
      builder.onResolve({ filter: /^slick:plugins$/ }, () => ({ path: 'slick:plugins', namespace: 'slick-plugins' }));
      builder.onLoad({ filter: /.*/, namespace: 'slick-plugins' }, () => ({
        contents: rendererRegistryModule(options),
        resolveDir: PLUGINS,
        loader: 'js',
      }));
    },
  };
}

// Written to a file, not resolved dynamically, so the set of privileged
// plugins is fixed at build time.
export const PLUGIN_NAMES_FILE = path.join(PLUGINS, 'names.generated.ts');

export function pluginNamesModule(names = discoverPlugins().map((entry) => entry.name)): string {
  return [
    '// Generated by `bun run typecheck`. Do not edit.',
    'export const PLUGINS = [',
    ...names.map((name) => `  '${name}',`),
    '] as const;',
    '',
  ].join('\n');
}

export function mainHalvesModule(): string {
  const all = discoverPlugins();
  const withMain = all.filter((entry) => entry.main);
  const needsEager = (entry: PluginEntry) => {
    const mainSource = fs.readFileSync(entry.main!, 'utf8');
    if (/\bboot\s*\(/.test(mainSource) || /['"](?:protocol|switches)['"]/.test(mainSource)) return true;
    const metaFile = path.join(entry.dir, 'meta.ts');
    return fs.existsSync(metaFile) && /\bdefaultEnabled\s*=\s*true\b/.test(fs.readFileSync(metaFile, 'utf8'));
  };
  const eager = withMain.filter(needsEager);
  const lazy = withMain.filter((entry) => !needsEager(entry));
  const withMeta = withMain.filter((entry) => fs.existsSync(path.join(entry.dir, 'meta.ts')));

  const lines = [
    '// Generated by scripts/lib/plugin.ts. Do not edit.',
    ...eager.map((entry, index) => `import p${index} from ${JSON.stringify(entry.main)};`),
    ...withMeta.map((entry, index) => `import * as m${index} from ${JSON.stringify(path.join(entry.dir, 'meta.ts'))};`),
    '',
    'export const mainPlugins = [',
    ...eager.map((_, index) => `  p${index},`),
    ...lazy.map(
      (entry) => `  { id: ${JSON.stringify(entry.name)}, load: () => import(${JSON.stringify(entry.main)}) },`,
    ),
    '];',
    '',
    'export const pluginMeta = {',
    ...withMeta.map(
      (entry, index) =>
        `  ${JSON.stringify(entry.name)}: { schema: m${index}.settings, defaultEnabled: m${index}.defaultEnabled },`,
    ),
    '};',
    '',
  ];
  return lines.join('\n');
}

// Repo-relative, `/`-separated: esbuild's metafile keys and the page's __slickHostModules keys!
export const repoPath = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

//each src module registers its own namespace so hot plugin bundles can import the live instance
export const hostModules: Plugin = {
  name: 'slick-host-modules',
  setup(builder) {
    builder.onLoad({ filter: /\.tsx?$/ }, async ({ path: file }) => {
      if (!file.startsWith(SRC + path.sep)) return;
      return {
        contents: `${await readFile(file, 'utf8')}
import * as __slickHostModule from ${JSON.stringify(`./${path.basename(file)}`)};
(globalThis.__slickHostModules ??= new Map()).set(${JSON.stringify(repoPath(file))}, __slickHostModule);
`,
        loader: file.endsWith('.tsx') ? 'tsx' : 'ts',
      };
    });
  },
};

const RESOLVING = Symbol('resolving');

/** Hands imports that leave a plugin's directory for the rest of src/ to `outside`. */
export function onImportOutside(builder: PluginBuild, dir: string, outside: (file: string) => OnResolveResult) {
  builder.onResolve({ filter: /.*/ }, async ({ path: p, kind, importer, resolveDir, pluginData }) => {
    if (pluginData === RESOLVING) return;
    const r = await builder.resolve(p, { kind, importer, resolveDir, pluginData: RESOLVING });
    if (r.errors.length) return { errors: r.errors };
    return r.namespace === 'file' && r.path.startsWith(SRC + path.sep) && !r.path.startsWith(dir + path.sep)
      ? outside(r.path)
      : { path: r.path, namespace: r.namespace, external: r.external, sideEffects: r.sideEffects };
  });
}

export { slickSharedAlias };
