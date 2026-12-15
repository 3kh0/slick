import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from './lib/paths.ts';
import { appPageHtml } from './slackSrc/app.ts';
import { downloadAll, fetchClientPage, parseClientPage } from './slackSrc/cdn.ts';
import { collectReferences, missingReferences } from './slackSrc/check.ts';
import { formatModule, type ModuleSource, splitChunk } from './slackSrc/split.ts';
import {
  type BuildMeta,
  buildDir,
  chunksDir,
  listBuilds,
  moduleFileName,
  modulesDir,
  prune,
  readMeta,
  removeMeta,
  resolveBuild,
  writeMeta,
} from './slackSrc/store.ts';

const HELP = `Usage: bun run slack-src <command> [options]

  fetch                  Download the current build from Slack's CDN (no sign-in needed)
                         and split it into one formatted file per module
    --from-app           Use the running dev app's exact build instead of the CDN's newest
    --force              Re-split a build you already have
  check [build]          Component and thunk names Slick refers to that the build lacks
  list                   Builds you have
  prune [--keep 3]       Delete all but the newest builds

Builds live in work/slack-src/<build>/: modules/<id>.js and chunks/. Search modules/ with rg.
Options: --build <name> (default: newest), --port <n>`;

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'from-app': { type: 'boolean' },
    force: { type: 'boolean' },
    build: { type: 'string' },
    port: { type: 'string' },
    keep: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
const [command, ...rest] = positionals;
const rel = (file: string) => path.relative(ROOT, file);
const port = opts.port ? Number(opts.port) : undefined;

function progress(label: string) {
  let last = 0;
  return (done: number, total: number) => {
    const now = Date.now();
    if (done !== total && now - last < 1_000) return;
    last = now;
    process.stderr.write(`\r${label} ${done}/${total}${done === total ? '\n' : ''}`);
  };
}

// Swapped in whole, and without meta.json until then, so an interrupted fetch never looks complete.
async function writeModules(build: string, modules: ModuleSource[]) {
  const staging = `${modulesDir(build)}.tmp`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  const report = progress('formatting modules');
  for (let i = 0; i < modules.length; i += 64) {
    await Promise.all(
      modules.slice(i, i + 64).map(async (m) => {
        const code = await formatModule(m.source);
        fs.writeFileSync(path.join(staging, moduleFileName(m.id)), code);
      }),
    );
    report(Math.min(i + 64, modules.length), modules.length);
  }
  removeMeta(build);
  fs.rmSync(modulesDir(build), { recursive: true, force: true });
  fs.renameSync(staging, modulesDir(build));
}

async function fetchCommand() {
  const html = opts['from-app'] ? await appPageHtml(port) : await fetchClientPage();
  const page = parseClientPage(html);
  const existing = readMeta(page.build);
  if (existing && !existing.partial && !opts.force) {
    console.log(`already have ${page.build} (${existing.modules} modules): ${rel(buildDir(page.build))}`);
    return;
  }

  console.log(`fetching ${page.build}: ${page.files.length} files from ${page.publicPath}`);
  const started = Date.now();
  const download = await downloadAll(page, chunksDir(page.build), { onProgress: progress('downloading') });

  const modules = new Map<string, ModuleSource>();
  for (const file of page.files) {
    if (download.failed.includes(file)) continue;
    const code = fs.readFileSync(path.join(chunksDir(page.build), file), 'utf8');
    for (const m of splitChunk(code, file)) modules.set(m.id, m);
  }
  await writeModules(page.build, [...modules.values()]);

  const meta: BuildMeta = {
    build: page.build,
    source: opts['from-app'] ? 'app' : 'cdn',
    fetchedAt: new Date().toISOString(),
    chunks: page.files.length - download.failed.length,
    modules: modules.size,
    bytes: download.bytes,
    ...(download.failed.length ? { partial: true } : {}),
  };
  writeMeta(meta);
  const mb = (download.bytes / 1024 / 1024).toFixed(0);
  console.log(
    `${meta.modules} modules from ${meta.chunks} files (${mb} MB, ${download.downloaded} downloaded) in ${Math.round((Date.now() - started) / 1000)} s`,
  );
  if (download.failed.length) {
    console.warn(`${download.failed.length} files failed to download; run fetch again to retry them`);
  }
  console.log(rel(buildDir(page.build)));
}

function* moduleSources(build: string) {
  for (const name of fs.readdirSync(modulesDir(build)))
    yield fs.readFileSync(path.join(modulesDir(build), name), 'utf8');
}

function check() {
  const build = resolveBuild(rest[0] ?? opts.build);
  const meta = readMeta(build)!;
  const { refs, unresolved } = collectReferences(ROOT, ['src/app', 'src/plugins']);
  const missing = missingReferences(refs, moduleSources(build));
  for (const ref of missing) console.log(`  ${ref.file}:${ref.line}  ${ref.kind} ${ref.name}`);
  const names = new Set(refs.map((r) => r.name));
  const gone = new Set(missing.map((r) => r.name));
  console.log(`${build}: ${names.size - gone.size}/${names.size} names Slick uses appear in this build`);
  if (meta.partial) console.log('this build is partial, so a missing name may just not be loaded yet');
  if (unresolved.length) {
    console.log(`not checked, ${unresolved.length} calls that don't give a name directly:`);
    for (const { file, line, kind } of unresolved) console.log(`  ${file}:${line}  ${kind}`);
  }
  if (missing.length) process.exitCode = 1;
}

function list() {
  const builds = listBuilds();
  if (!builds.length) return console.log('none yet; run: bun run slack-src fetch');
  for (const b of builds) {
    const mb = `${(b.bytes / 1024 / 1024).toFixed(0)} MB`;
    console.log(
      `${b.build.padEnd(26)} ${b.source.padEnd(10)} ${b.fetchedAt.slice(0, 16)}  ${String(b.modules).padStart(6)} modules  ${mb}${b.partial ? '  partial' : ''}`,
    );
  }
}

const COMMANDS: Record<string, () => unknown> = {
  fetch: fetchCommand,
  check,
  list,
  prune: () => {
    const keep = Number(opts.keep ?? 3);
    if (!Number.isInteger(keep) || keep < 0) throw new Error('--keep takes a whole number, e.g. --keep 2');
    const removed = prune(keep);
    console.log(removed.length ? `deleted ${removed.join(', ')}` : 'nothing to delete');
  },
};

if (!command || opts.help || command === 'help') {
  console.log(HELP);
} else if (!COMMANDS[command]) {
  console.error(`Unknown command "${command}".\n\n${HELP}`);
  process.exitCode = 1;
} else {
  try {
    await COMMANDS[command]();
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
