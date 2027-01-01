// Stages the runnable Electron app into dist/desktop/ (also packaging's input).

import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build, type Metafile } from 'esbuild';
import { mainHalvesModule, slickSharedAlias } from '../lib/plugin.ts';
import { DESKTOP, DIST_DESKTOP, MONACO, ROOT, SLICK_JS, SRC } from '../lib/paths.ts';
import { versions } from '../lib/versions.ts';
import { buildDesktopEarly, buildDesktopRuntime } from './app.ts';
import { buildHuddleCapture } from './macHuddleCapture.ts';
import { HOT_DIR } from './hot.ts';

const define = {
  __SLICK_VERSION__: JSON.stringify(versions.version),
  __SLICK_BUILD__: JSON.stringify(versions.build),
};

// main is ESM (import.meta.url, top-level await); preloads must be CJS.
const entries = [
  { entry: 'boot.ts', out: 'boot.js', format: 'esm' },
  { entry: 'main.ts', out: 'main.js', format: 'esm' },
  { entry: 'preload.ts', out: 'preload.js', format: 'cjs' },
  { entry: 'windows/cssEditorPreload.ts', out: 'cssEditorPreload.js', format: 'cjs' },
  { entry: 'windows/cookieLoginPreload.ts', out: 'cookieLoginPreload.js', format: 'cjs' },
] as const;

// The Monaco 0.58 files a CSS editor actually loads; the full min/vs is ~25 MB.
// editor.main requires every *.worker-* stub, but only fetches the css and
// editor workers behind them, so the 8 MB ts/html/json workers are left out.
const MONACO_CSS_FILES = [
  'assets/css.worker-lEaMCAnc.js',
  'assets/editor.worker-Dpo8bqBT.js',
  'assets/editorWebWorkerMain-BzwloDwN.js',
  'basic-languages/monaco.contribution.js',
  'css-CaeNmE3S.js',
  'css.worker-C7XcYe5x.js',
  'cssMode-DpEkhVlW.js',
  'editor-CG9c2pE-.js',
  'editor/editor.main.css',
  'editor/editor.main.js',
  'html.worker-VIR_LTyv.js',
  'index-BVflv2uG.js',
  'json.worker-DzWXGkG8.js',
  'loader.js',
  'lspLanguageFeatures-IeRAvoKK.js',
  'monaco.contribution-BRs4bdz5.js',
  'monaco.contribution-ChoOM5Gg.js',
  'monaco.contribution-DKFaWvum.js',
  'monaco.contribution-DbKqsbmO.js',
  'nls.messages-loader.js',
  'toggleHighContrast-CmI6H2gJ.js',
  'ts.worker-Dp2_QI6H.js',
  'workers-B_Zs9c54.js',
] as const;

/** Builds slick.js and stages it where the desktop app serves it from. */
export async function stageApp({ debug = false, hot = false } = {}): Promise<Metafile> {
  const { metafile } = await buildDesktopRuntime({ debug, hot });
  // Served over slick://; session.ts resolves it relative to this dir in dev.
  const out = path.join(DIST_DESKTOP, 'slick.js');
  await copyFile(SLICK_JS, `${out}.tmp`);
  await rename(`${out}.tmp`, out);
  return metafile;
}

export async function buildDesktop({ debug = false, hot = false } = {}) {
  await mkdir(DIST_DESKTOP, { recursive: true });
  buildHuddleCapture();
  if (process.platform === 'linux') {
    const flags = execFileSync('pkg-config', ['--cflags', '--libs', 'gio-unix-2.0', 'x11'], { encoding: 'utf8' });
    execFileSync(
      'cc',
      [
        '-O2',
        path.join(ROOT, 'packaging/linux/HuddleShortcut.c'),
        '-o',
        path.join(DIST_DESKTOP, 'HuddleShortcut'),
        ...flags.trim().split(/\s+/),
      ],
      { stdio: 'inherit' },
    );
  }
  if (process.platform === 'win32') {
    const compiler = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'Microsoft.NET',
      'Framework64',
      'v4.0.30319',
      'csc.exe',
    );
    for (const helper of ['HuddleAudio', 'HuddleInk', 'HuddleShortcut'])
      execFileSync(
        compiler,
        [
          '/nologo',
          '/optimize+',
          '/target:exe',
          '/out:' + path.join(DIST_DESKTOP, helper + '.exe'),
          path.join(ROOT, 'packaging/windows', helper + '.cs'),
        ],
        { stdio: 'inherit' },
      );
  }
  await rm(HOT_DIR, { recursive: true, force: true });
  await rm(path.join(DIST_DESKTOP, 'chunks'), { recursive: true, force: true });
  const [app, early] = await Promise.all([stageApp({ debug, hot }), buildDesktopEarly({ debug, hot })]);

  // Main halves are fixed at build time via a generated module, so nothing
  // dropped into a plugins directory later gains Node access.
  const generated = path.join(SRC, 'desktop', 'mainPlugins.generated.ts');
  await writeFile(generated, mainHalvesModule());

  const earlyPlugin = {
    name: 'slick-early-code',
    setup(b: import('esbuild').PluginBuild) {
      b.onResolve({ filter: /^slick:early$/ }, () => ({ path: 'slick:early', namespace: 'slick-early' }));
      b.onLoad({ filter: /.*/, namespace: 'slick-early' }, () => ({
        contents: `export default ${JSON.stringify(early.code)};`,
        loader: 'js',
      }));
    },
  };

  const main: Metafile[] = [early.metafile];
  for (const { entry, out, format } of entries) {
    const split = entry === 'main.ts';
    const result = await build({
      entryPoints: [path.join(DESKTOP, entry)],
      absWorkingDir: ROOT,
      ...(split
        ? { outdir: DIST_DESKTOP, splitting: true, entryNames: '[name]', chunkNames: 'chunks/[name]-[hash]' }
        : { outfile: path.join(DIST_DESKTOP, out) }),
      bundle: true,
      platform: 'node',
      format,
      banner:
        format === 'esm'
          ? {
              js: "import { createRequire as slickCreateRequire } from 'node:module'; const require = slickCreateRequire(import.meta.url);",
            }
          : undefined,
      target: 'node22',
      minify: !debug,
      sourcemap: debug ? 'inline' : false,
      external: ['electron'],
      loader: { '.ico': 'binary', '.png': 'dataurl', '.woff2': 'dataurl' },
      plugins: entry === 'preload.ts' ? [earlyPlugin, slickSharedAlias] : [slickSharedAlias],
      define,
      metafile: true,
    });
    main.push(result.metafile);
    console.log(`[build:desktop] ${out}`);
  }

  const haikuLicenses = path.join(DIST_DESKTOP, 'licenses/HaikuWarning');
  await mkdir(haikuLicenses, { recursive: true });
  for (const notice of ['DICTIONARY-NOTICE.txt', 'CMUDICT-LICENSE.txt']) {
    await copyFile(path.join(ROOT, 'src/plugins/HaikuWarning', notice), path.join(haikuLicenses, notice));
  }

  const monacoStage = path.join(DIST_DESKTOP, 'monaco', 'vs');
  await rm(path.dirname(monacoStage), { recursive: true, force: true });
  for (const relative of MONACO_CSS_FILES) {
    const destination = path.join(monacoStage, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(MONACO, relative), destination);
  }

  await writeFile(
    path.join(DIST_DESKTOP, 'package.json'),
    `${JSON.stringify({ name: 'slick', version: versions.version, main: 'boot.js', type: 'module' }, null, 2)}\n`,
  );

  console.log(`[build:desktop] staged ${DIST_DESKTOP}`);
  return { app, main };
}
