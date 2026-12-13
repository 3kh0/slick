// node scripts/bench/desktop-perf-run.ts [--configs stock,main,branch,gemini] [--rounds 5] [--define '{"name":{...}}'|file]
// Run inside the bench desktop. Relaunches the app for every config through work/bench-launch.sh, rotating the config
// order each round, and writes work/bench-results/<timestamp>.json plus a table of paired deltas against --baseline.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, freemem, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  Bench,
  Cdp,
  DEFAULTS,
  HELPER,
  loadavg,
  pageTarget,
  quantile,
  round,
  sleep,
  type Json,
  type Options,
  type RunResult,
} from './desktop-perf.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const SLACK_DIR = join(ROOT, 'work/slack-dl/x/usr/lib/slack');

interface Config {
  build?: string;
  stock?: boolean;
  slack?: boolean;
  settings?: Json;
}

const BUILTIN: Record<string, Config> = {
  stock: { build: 'work/builds/main', stock: true },
  main: { build: 'work/builds/main' },
  branch: { build: 'work/builds/branch' },
  gemini: { build: 'work/builds/gemini' },
  'slack-official': { slack: true },
};

const LIMITATIONS = [
  'stock = the main build with sessionStorage slick:preload-recovery: Slack runs unmodified in the page, but Slick’s Electron main process (patched app, switches, IPC handlers) still runs. Cold launch is not recorded for stock.',
  'gemini’s build also changes the main process (e.g. V8 flags); preload-recovery cannot remove those, which is intended for gemini but means its stock-relative numbers include them.',
  'slack-official uses Slack’s own Electron/Chromium, which differs from Slick’s, and a copy of the bench profile.',
  'Real account: content, unread state and network vary between rounds; configs are interleaved and rotated to spread that drift evenly.',
  'Timings use in-page event timestamps to 2 rAFs after the end condition, so they include rendering but not compositor/display latency.',
];

const { values: a } = parseArgs({
  options: {
    configs: { type: 'string', default: 'stock,main,branch,gemini' },
    define: { type: 'string' },
    baseline: { type: 'string', default: 'main' },
    rounds: { type: 'string', default: '5' },
    profile: { type: 'string', default: join(ROOT, 'work/bench-profile') },
    cdp: { type: 'string', default: 'http://127.0.0.1:9229' },
    channels: { type: 'string', default: '' },
    count: { type: 'string' },
    boots: { type: 'string' },
    passes: { type: 'string' },
    qs: { type: 'string' },
    overlays: { type: 'string' },
    runs: { type: 'string' },
    idle: { type: 'string' },
    'settle-min': { type: 'string' },
    'no-trace': { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});

const defined: Record<string, Config> = a.define
  ? JSON.parse(existsSync(a.define) ? readFileSync(a.define, 'utf8') : a.define)
  : {};
const configs = Object.fromEntries(
  a.configs!.split(',').map((name) => {
    const c = defined[name] ?? BUILTIN[name];
    if (!c) throw new Error(`unknown config ${name}; define it with --define`);
    if (!c.slack && !existsSync(join(resolve(ROOT, c.build!), 'main.js')))
      throw new Error(`${name}: no build at ${c.build}`);
    return [name, c];
  }),
);
const names = Object.keys(configs);
const rounds = Number(a.rounds);
const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
const base: Omit<Options, 'stock' | 'slick' | 'procMatch'> = {
  ...DEFAULTS,
  channels: a.channels ? a.channels.split(',').filter(Boolean) : [],
  count: num(a.count, DEFAULTS.count),
  boots: num(a.boots, DEFAULTS.boots),
  passes: num(a.passes, DEFAULTS.passes),
  qs: num(a.qs, DEFAULTS.qs),
  overlays: num(a.overlays, DEFAULTS.overlays),
  runs: num(a.runs, DEFAULTS.runs),
  idle: num(a.idle, DEFAULTS.idle),
  settleMin: num(a['settle-min'], DEFAULTS.settleMin),
  trace: !a['no-trace'],
};

const profile = resolve(a.profile!);
const settingsFile = join(profile, 'slick/settings.json');
const originalSettings = existsSync(settingsFile) ? readFileSync(settingsFile, 'utf8') : null;
const slackProfile = `${profile}.slack-official`;

function merge(target: Json, source: Json): Json {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return source;
  const out = { ...(target && typeof target === 'object' && !Array.isArray(target) ? target : {}) };
  for (const [k, v] of Object.entries(source)) out[k] = merge(out[k], v);
  return out;
}

function writeSettings(overrides: Json) {
  mkdirSync(join(profile, 'slick'), { recursive: true });
  const current = originalSettings ? JSON.parse(originalSettings) : {};
  writeFileSync(settingsFile, JSON.stringify(overrides ? merge(current, overrides) : current, null, 2));
}

function killApps() {
  for (const pattern of [join(ROOT, 'node_modules/electron/dist/electron'), join(SLACK_DIR, 'slack')]) {
    try {
      execFileSync('pkill', ['-f', pattern]);
    } catch {}
  }
}

let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  killApps();
  if (originalSettings === null) rmSync(settingsFile, { force: true });
  else writeFileSync(settingsFile, originalSettings);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    restore();
    process.exit(130);
  });
}

function processStartEpoch(pid: number) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const startTicks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
    const btime = Number(/^btime (\d+)/m.exec(readFileSync('/proc/stat', 'utf8'))![1]);
    return btime * 1000 + startTicks * 10;
  } catch {
    return NaN;
  }
}

async function launch(c: Config) {
  killApps();
  await sleep(1500);
  let pid: number;
  const spawnedAt = Date.now();
  if (c.slack) {
    for (const f of ['SingletonLock', 'SingletonSocket', 'SingletonCookie'])
      rmSync(join(slackProfile, f), { force: true });
    const child = spawn(
      join(SLACK_DIR, 'slack'),
      [`--user-data-dir=${slackProfile}`, '--remote-debugging-port=9229', '--no-sandbox'],
      { detached: true, stdio: 'ignore', env: { ...process.env, DISPLAY: process.env.DISPLAY ?? ':0' } },
    );
    child.unref();
    pid = child.pid!;
  } else {
    const out = execFileSync('bash', [join(ROOT, 'work/bench-launch.sh'), resolve(ROOT, c.build!)], {
      env: { ...process.env, PROFILE: profile },
      encoding: 'utf8',
    });
    pid = Number(/launched (\d+)/.exec(out)?.[1]);
  }
  const started = processStartEpoch(pid);
  const t0 = Math.abs(started - spawnedAt) < 5000 ? started : spawnedAt;
  const end = Date.now() + 120_000;
  let target: Json = null;
  while (!target && Date.now() < end) {
    target = await pageTarget(a.cdp!).catch(() => null);
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('no Slack client page target within 120s');
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HELPER });
  let boot: Json = null;
  while (!boot?.readyAt && Date.now() < end) {
    boot = await cdp.eval(`${HELPER} && __bench.boot()`).catch(() => null);
    if (!boot?.readyAt) await sleep(100);
  }
  if (!boot?.readyAt) throw new Error('workspace not ready within 120s of launch');
  return {
    cdp,
    cold: { coldMs: boot.readyEpoch - t0, readyOnAttach: boot.readyOnInstall, t0FromProc: t0 === started },
  };
}

function sha(file: string) {
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12);
  } catch {
    return null;
  }
}

function git(...args: string[]) {
  try {
    return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

const meta = {
  started: new Date().toISOString(),
  commit: git('rev-parse', 'HEAD'),
  dirtyFiles: git('status', '--porcelain')?.split('\n').filter(Boolean).length ?? null,
  configs: Object.fromEntries(
    names.map((n) => {
      const c = configs[n];
      const dir = c.slack ? SLACK_DIR : resolve(ROOT, c.build!);
      const file = c.slack ? join(dir, 'slack') : join(dir, 'slick.js');
      return [
        n,
        {
          ...c,
          dir,
          slickJs: sha(file),
          mainJs: c.slack ? null : sha(join(dir, 'main.js')),
          builtAt: existsSync(file) ? statSync(file).mtime.toISOString() : null,
        },
      ];
    }),
  ),
  rounds,
  baseline: a.baseline,
  options: base,
  host: {
    cpus: availableParallelism(),
    memGB: round(totalmem() / 2 ** 30),
    freeGB: round(freemem() / 2 ** 30),
    loadStart: loadavg(),
  },
  limitations: LIMITATIONS,
};

type Entry = {
  round: number;
  position: number;
  config: string;
  load: number[][];
  cold?: { coldMs: number; readyOnAttach: boolean; t0FromProc: boolean };
  browser?: string;
  error?: string;
  result?: RunResult;
};
const entries: Entry[] = [];
let pinned = base.channels;
const dropped = new Set<string>();
const stamp = meta.started.replace(/[:.]/g, '-');
const outFile = a.out ?? join(ROOT, 'work/bench-results', `${stamp}.json`);
mkdirSync(join(outFile, '..'), { recursive: true });

function samplesFor(e: Entry, key: string): number[] {
  if (key === 'launch.coldMs')
    return e.cold && !e.cold.readyOnAttach && !configs[e.config].stock ? [e.cold.coldMs] : [];
  const r = e.result;
  if (!r) return [];
  const dot = key.indexOf('.');
  const [name, metric] = [key.slice(0, dot), key.slice(dot + 1)];
  const s = r.scenarios[name];
  if (!s) return [];
  if (name === 'switch' && s.records) {
    return s.records.filter((rec) => !dropped.has(rec.channel as string)).map((rec) => rec[metric] as number);
  }
  return s.samples[metric] ?? [];
}

function summarize(values: number[]) {
  return {
    n: values.length,
    median: round(quantile(values, 0.5)),
    p25: round(quantile(values, 0.25)),
    p75: round(quantile(values, 0.75)),
    p95: round(quantile(values, 0.95)),
  };
}

function aggregate() {
  const keys = new Set<string>(['launch.coldMs']);
  for (const e of entries)
    for (const [n, s] of Object.entries(e.result?.scenarios ?? {}))
      for (const k of Object.keys(s.samples)) keys.add(`${n}.${k}`);
  const out: Record<string, Json> = {};
  for (const config of names) {
    const mine = entries.filter((e) => e.config === config);
    const metrics: Record<string, Json> = {};
    for (const key of keys) {
      const pooled = mine.flatMap((e) => samplesFor(e, key));
      const perRound = new Map(mine.map((e) => [e.round, quantile(samplesFor(e, key), 0.5)]));
      const m: Json = summarize(pooled);
      if (config !== a.baseline && names.includes(a.baseline!)) {
        const deltas: number[] = [];
        const baseMedians: number[] = [];
        for (const b of entries.filter((e) => e.config === a.baseline)) {
          const mineMedian = perRound.get(b.round);
          const baseMedian = quantile(samplesFor(b, key), 0.5);
          if (Number.isFinite(mineMedian) && Number.isFinite(baseMedian)) {
            deltas.push(mineMedian! - baseMedian);
            baseMedians.push(baseMedian);
          }
        }
        const baseline = quantile(baseMedians, 0.5);
        m.delta = { ...summarize(deltas), pct: baseline ? round((quantile(deltas, 0.5) / baseline) * 100) : null };
      }
      metrics[key] = m;
    }
    const scenarios: Record<string, { attempted: number; samples: number; failures: number }> = {};
    for (const e of mine) {
      for (const [n, s] of Object.entries(e.result?.scenarios ?? {})) {
        const t = (scenarios[n] ??= { attempted: 0, samples: 0, failures: 0 });
        t.attempted += s.attempted;
        const failed = s.failures.filter((f) => !f.reason.startsWith('warm-up: ')).length;
        t.samples += s.attempted - failed;
        t.failures += failed;
      }
    }
    out[config] = {
      runs: mine.length,
      errors: mine.filter((e) => e.error).map((e) => `round ${e.round}: ${e.error}`),
      problems: mine.flatMap((e) => (e.result?.problems ?? []).map((p) => `round ${e.round}: ${p}`)),
      scenarios,
      metrics,
    };
  }
  return out;
}

function save() {
  const summary = aggregate();
  writeFileSync(
    outFile,
    JSON.stringify(
      {
        meta: {
          ...meta,
          loadEnd: loadavg(),
          finished: new Date().toISOString(),
          channels: { pinned, dropped: [...dropped] },
        },
        summary,
        entries,
      },
      null,
      1,
    ),
  );
  return summary;
}

const TABLE = [
  'launch.coldMs',
  'boot.readyMs',
  'boot.fcpMs',
  'boot.appCpuMs',
  'bootTrace.mainThreadMs',
  'first.switchMs',
  'first.switcher.openSettledMs',
  'settle.settledAfterReadyMs',
  'switch.ms',
  'switch.recalcMs',
  'switcher.openMs',
  'switcher.openSettledMs',
  'switcher.resultsMs',
  'switcher.closeSettledMs',
  'menu.openSettledMs',
  'menu.closeSettledMs',
  'dialog.openSettledMs',
  'dialog.closeSettledMs',
  'restyle.switcher.openElements',
  'restyle.menu.openElements',
  'restyle.dialog.openElements',
  'scroll.frameP95',
  'scroll.droppedFrames',
  'scroll.recalcMs',
  'hover.frameP95',
  'hover.recalcMs',
  'idle.appCpuPct',
  'idle.rendererCpuPct',
  'memory.heapMB',
  'memory.appPssMB',
  'memory.retainedHeapMB',
];

function printTable(summary: Record<string, Json>) {
  const cell = (m: Json) => (m?.n ? `${m.median} [${m.p25}–${m.p75}] n=${m.n}` : 'n=0');
  const dcell = (m: Json) =>
    m?.delta?.n
      ? `Δ${m.delta.median > 0 ? '+' : ''}${m.delta.median}${m.delta.pct === null ? '' : ` (${m.delta.pct}%)`}`
      : '';
  const w = 30;
  console.log(['metric'.padEnd(30), ...names.map((n) => n.padEnd(w + 16))].join(' '));
  for (const key of TABLE) {
    console.log(
      [
        key.padEnd(30),
        ...names.map((n) => `${cell(summary[n].metrics[key]).padEnd(w)} ${dcell(summary[n].metrics[key]).padEnd(15)}`),
      ].join(' '),
    );
  }
  for (const n of names) {
    const s = summary[n];
    const counts = Object.entries(s.scenarios as Record<string, Json>).map(
      ([k, v]) => `${k} ${v.samples}/${v.attempted}${v.failures ? ` fail=${v.failures}` : ''}`,
    );
    console.log(`${n}: ${counts.join(', ')}`);
    for (const p of [...s.errors, ...s.problems]) console.log(`  ! ${p}`);
  }
}

if (Object.values(configs).some((c) => c.slack)) {
  killApps();
  await sleep(1500);
  rmSync(slackProfile, { recursive: true, force: true });
  cpSync(join(profile, 'profile'), slackProfile, { recursive: true });
}

try {
  for (let r = 0; r < rounds; r++) {
    const order = names.map((_, i) => names[(i + r) % names.length]);
    for (const [position, config] of order.entries()) {
      const c = configs[config];
      const entry: Entry = { round: r, position, config, load: [loadavg()] };
      entries.push(entry);
      console.error(`round ${r + 1}/${rounds} ${config} (load ${entry.load[0].join(' ')})`);
      let cdp: Cdp | undefined;
      try {
        if (!c.slack) writeSettings(c.settings);
        const launched = await launch(c);
        cdp = launched.cdp;
        entry.cold = launched.cold;
        entry.browser = (await (await fetch(`${a.cdp}/json/version`)).json()).Browser;
        const bench = new Bench(cdp, {
          ...base,
          channels: pinned.filter((id) => !dropped.has(id)),
          stock: !!c.stock,
          slick: !c.stock && !c.slack,
          procMatch: c.slack ? join(SLACK_DIR, 'slack') : DEFAULTS.procMatch,
        });
        entry.result = await bench.run();
        if (!pinned.length) pinned = entry.result.channels.used;
        for (const id of [...entry.result.channels.dropped, ...entry.result.channels.missing]) dropped.add(id);
      } catch (e) {
        entry.error = String((e as Error)?.stack ?? e);
        console.error(`  ${config} failed: ${(e as Error)?.message ?? e}`);
      } finally {
        cdp?.close();
        entry.load.push(loadavg());
        save();
      }
    }
  }
} finally {
  restore();
}
const summary = save();
printTable(summary);
console.log(`\nresults: ${outFile}`);
