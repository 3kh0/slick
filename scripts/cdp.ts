import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  CdpSession,
  click,
  connectPage,
  emulateFocus,
  EvaluationError,
  evaluate,
  evaluateText,
  insertText,
  listTargets,
  press,
  READY_EXPRESSION,
  screenshot,
  slackPages,
  sleep,
  waitForReady,
} from './lib/cdp.ts';
import {
  clearState,
  CONSOLE_LOG,
  type ConsoleEntry,
  type DevEvent,
  EVENTS_LOG,
  killAll,
  orphanPid,
  readJsonl,
  readState,
  SHOTS_DIR,
} from './lib/devState.ts';
import { changeOutcome, formatLog, parseSince, selectLogs } from './lib/devQuery.ts';
import { ROOT, SRC, THEMES } from './lib/paths.ts';

const HELP = `Usage: bun run cdp <command> [options]

Start the dev app first: bun run desktop:dev -- --detach

  status                      Is it running and ready? Port, pids, plugin errors
  wait [--change]             Wait until Slick has loaded; with --change, until your
                              latest edit is applied (hot reload or reload)
  eval <code> | -f <file> | - Run code in Slack's page (top-level await works) and
                              print the result, as JSON where it can be
  reload                      Reload Slack and wait until Slick has loaded again
  logs [--since 5m] [--errors] [--all]
                              Page console output; by default problems and [slick] lines.
                              Electron's own output is in work/dev/main.log
  shot [selector] [-o file]   Screenshot the window, or crop to an element
  plugin list                 Plugins with enabled/running state and start errors
  plugin enable|disable <Id>  Turn a plugin on or off in the running app
  click <selector>            Click the centre of an element
  type <text>                 Insert text at the focused element
  press <key>                 Press a key: Enter, Escape, e, Meta+K, Shift+ArrowUp
  stop                        Stop the dev app for this checkout

Options: --port <n> (default: this checkout's dev app), --timeout <s>
         --target <id> picks a Slack window when several are open (ids: cdp status)`;

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string' },
    target: { type: 'string' },
    timeout: { type: 'string' },
    change: { type: 'boolean' },
    file: { type: 'string', short: 'f' },
    output: { type: 'string', short: 'o' },
    since: { type: 'string' },
    errors: { type: 'boolean' },
    all: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

const [command, ...rest] = positionals;
const timeoutMs = (fallback: number) => (opts.timeout ? Number(opts.timeout) * 1_000 : fallback);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const NO_PORT = 'The dev app is running without a debugging port. Restart it with --detach or --cdp.';

function findApp(): { port: number; target?: string } | null {
  if (opts.port) return { port: Number(opts.port), target: opts.target };
  const state = readState();
  if (!state) return null;
  if (!state.port) fail(NO_PORT);
  return { port: state.port, target: opts.target ?? state.mainTarget };
}

function requireApp() {
  return findApp() ?? fail('No dev app is running for this checkout. Start one with: bun run desktop:dev -- --detach');
}

async function withPage<T>(fn: (session: CdpSession) => Promise<T>): Promise<T> {
  const { port, target } = requireApp();
  if (opts.target && !slackPages(await listTargets(port)).some((page) => page.id === target))
    fail(`No Slack window ${target}. See: bun run cdp status`);
  const session = await connectPage(port, target);
  try {
    return await fn(session);
  } finally {
    session.close();
  }
}

type PluginInfo = { id: string; enabled: boolean; running: boolean; active: boolean; startError: string | null };
const PLUGINS = `__slickPluginManager.info().map(({ id, enabled, running, active, startError }) =>
  ({ id, enabled, running, active, startError: startError ? String(startError) : null }))`;

async function status() {
  const state = readState();
  if (!state) {
    console.log('not running');
    process.exit(1);
  }
  const report: Record<string, unknown> = {
    running: true,
    ready: state.ready,
    port: state.port ?? 'none',
    runnerPid: state.runnerPid,
    electronPid: state.electronPid,
    label: state.label,
    background: Boolean(state.background),
    profile: path.relative(ROOT, state.profile) || state.profile,
    startedAt: state.startedAt,
  };
  if (state.port) {
    const pages = slackPages(await listTargets(state.port).catch(() => []));
    if (pages.length > 1) report.windows = pages.map((p) => `${p.id}${p.id === state.mainTarget ? ' (default)' : ''}`);
    const plugins = await withPage((s) => evaluate<PluginInfo[]>(s, PLUGINS)).catch(() => null);
    if (plugins) {
      report.pluginsRunning = plugins.filter((p) => p.running).length;
      report.pluginsEnabled = plugins.filter((p) => p.enabled).length;
      const failed = plugins.filter((p) => p.startError).map((p) => `${p.id}: ${p.startError}`);
      if (failed.length) report.startErrors = failed;
    }
  }
  const problems = selectLogs(readJsonl<ConsoleEntry>(CONSOLE_LOG), { errors: true });
  report.consoleProblems = problems.length;
  for (const [key, value] of Object.entries(report)) {
    console.log(`${key.padEnd(16)} ${Array.isArray(value) ? value.join('\n'.padEnd(18)) : value}`);
  }
}

// The runner logs a change after its debounce, so anything older is a previous edit's.
function newestSourceChange(): number {
  let newest = 0;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.endsWith('.generated.ts')) continue;
      const file = path.join(dir, entry.name);
      newest = Math.max(newest, fs.statSync(file).mtimeMs);
      if (entry.isDirectory()) walk(file);
    }
  };
  for (const dir of [SRC, THEMES]) walk(dir);
  return newest;
}

async function waitCommand() {
  const deadline = timeoutMs(120_000);
  if (!opts.change) {
    const started = Date.now();
    // desktop:dev takes a moment to write its state after it starts
    const find = () => findApp() ?? (Date.now() - started > 15_000 ? requireApp() : null);
    await waitForReady(find, deadline).catch((error) => fail(error.message));
    return console.log('ready');
  }
  requireApp();
  const since = newestSourceChange();
  const end = Date.now() + deadline;
  let seen = false;
  while (Date.now() < end) {
    const outcome = changeOutcome(readJsonl<DevEvent>(EVENTS_LOG), since);
    if (outcome.status === 'applied') return console.log(`applied (${outcome.how})`);
    if (outcome.status === 'ignored') return console.log('nothing to apply (no built file changed)');
    if (outcome.status === 'failed') fail(`failed: ${outcome.message}`);
    if (outcome.status === 'pending') seen = true;
    await sleep(250);
  }
  fail(seen ? 'the change was picked up but not applied in time' : 'no change picked up; did the file save?');
}

async function evalCommand() {
  let code: string;
  if (opts.file) code = fs.readFileSync(opts.file, 'utf8');
  else if (rest[0] === '-') code = fs.readFileSync(0, 'utf8');
  else code = rest.join(' ');
  if (!code.trim()) fail('Nothing to evaluate. Pass code, -f <file>, or - for stdin.');
  try {
    const text = await withPage((s) => evaluateText(s, code, timeoutMs(30_000)));
    if (text) console.log(text);
  } catch (error) {
    if (error instanceof EvaluationError) fail(error.message);
    throw error;
  }
}

async function reload() {
  await withPage(async (s) => {
    await evaluate(s, 'globalThis.__slickCdpBeforeReload = true');
    await s.send('Page.reload', {}, 5_000).catch(() => {});
  });
  const end = Date.now() + timeoutMs(120_000);
  while (Date.now() < end) {
    await sleep(500);
    const loaded = await withPage((s) =>
      evaluate<boolean>(s, `!globalThis.__slickCdpBeforeReload && ${READY_EXPRESSION}`, 5_000),
    ).catch(() => false);
    if (loaded) return console.log('reloaded');
  }
  fail('Slick did not load again in time');
}

async function logs() {
  const filter = { since: opts.since ? parseSince(opts.since) : undefined, errors: opts.errors, all: opts.all };
  for (const e of selectLogs(readJsonl<ConsoleEntry>(CONSOLE_LOG), filter).slice(-100)) console.log(formatLog(e));
}

async function shot() {
  const png = await withPage((s) => screenshot(s, rest[0]));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.resolve(opts.output ?? path.join(SHOTS_DIR, `${stamp}.png`));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
  console.log(file);
}

async function plugin() {
  const [action, id] = rest;
  if (action === 'list' || !action) {
    const plugins = await withPage((s) => evaluate<PluginInfo[]>(s, PLUGINS));
    for (const p of plugins) {
      const state = p.running ? 'running' : p.enabled ? 'enabled' : 'off';
      console.log(`${p.id.padEnd(28)} ${state.padEnd(8)}${p.startError ? ` error: ${p.startError}` : ''}`);
    }
    return;
  }
  if ((action !== 'enable' && action !== 'disable') || !id) fail('Usage: bun run cdp plugin enable|disable <Id>');
  const enabled = action === 'enable';
  const result = await withPage(async (s) => {
    const known = await evaluate<boolean>(s, `__slickPluginManager.info().some((p) => p.id === ${JSON.stringify(id)})`);
    if (!known) fail(`No plugin with id ${id}. See: bun run cdp plugin list`);
    const saved = await evaluate<boolean>(
      s,
      `__slickPluginManager.config.setPluginEnabled(${JSON.stringify(id)}, ${enabled})`,
    );
    if (saved !== true) fail(`Couldn't save the setting for ${id}`);
    const end = Date.now() + timeoutMs(10_000);
    let info: PluginInfo | undefined;
    while (Date.now() < end) {
      info = (await evaluate<PluginInfo[]>(s, PLUGINS)).find((p) => p.id === id);
      if (info?.enabled === enabled) {
        if (enabled ? info.startError || info.running === info.active : !info.running) break;
      }
      await sleep(200);
    }
    return info;
  });
  if (enabled && result?.startError) fail(`${id} failed to start: ${result.startError}`);
  console.log(`${id} ${result?.running ? 'running' : enabled ? 'enabled (not running here)' : 'off'}`);
}

async function input(kind: 'click' | 'type' | 'press') {
  const arg = kind === 'type' ? rest.join(' ') : rest[0];
  if (!arg) fail(`Usage: bun run cdp ${kind} <${kind === 'click' ? 'selector' : kind === 'type' ? 'text' : 'key'}>`);
  await withPage(async (s) => {
    await emulateFocus(s);
    if (kind === 'click') await click(s, arg);
    else if (kind === 'type') await insertText(s, arg);
    else await press(s, arg);
  });
}

async function stop() {
  const state = readState();
  const pids = (state ? [state.runnerPid, state.electronPid] : [orphanPid()]).filter((pid) => pid !== undefined);
  if (!pids.length) return console.log('not running');
  await killAll(pids);
  clearState();
  console.log('stopped');
}

const COMMANDS: Record<string, () => Promise<unknown>> = {
  status,
  wait: waitCommand,
  eval: evalCommand,
  reload,
  logs,
  shot,
  plugin,
  click: () => input('click'),
  type: () => input('type'),
  press: () => input('press'),
  stop,
};

if (!command || opts.help || command === 'help') {
  console.log(HELP);
} else if (!COMMANDS[command]) {
  fail(`Unknown command "${command}".\n\n${HELP}`);
} else {
  try {
    await COMMANDS[command]();
  } catch (error) {
    fail((error as Error).message);
  }
}
