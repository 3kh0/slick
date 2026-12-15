import { CdpSession, evaluate, listTargets, READY_EXPRESSION, sleep, slackPages } from './cdp.ts';
import { appendJsonl, CONSOLE_LOG, type ConsoleEntry, logEvent } from './devState.ts';

const MAX_TEXT = 4_000;
const RELOADED = /^\[slick\] reloaded (\S+)/;
const HOT_FAILED = /^\[slick\] (hot )?reload failed/;
const HOT_URL = 'slick://app/hot/';

function argText(arg: any): string {
  if (arg.type === 'string') return arg.value;
  if (arg.value !== undefined) return JSON.stringify(arg.value);
  return arg.description ?? arg.type;
}

export function consoleText(args: any[]): string {
  const text = args.map(argText).join(' ');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

export type MonitorHooks = { onReady(): void; onNotReady(): void; onMainTarget(id: string | undefined): void };

// Records every Slack page's console, tracks whether Slick is loaded, and logs hot reloads.
export function startMonitor(port: number, hooks: MonitorHooks): void {
  const sessions = new Map<string, CdpSession>();
  const ready = new Set<string>();
  let wasReady = false;
  let mainTarget: string | undefined;
  let hotError = '';

  const updateMain = () => {
    if (mainTarget && sessions.has(mainTarget)) return;
    const next = sessions.keys().next().value;
    if (next === mainTarget) return;
    mainTarget = next;
    hooks.onMainTarget(next);
  };

  const update = () => {
    const isReady = ready.size > 0;
    if (isReady === wasReady) return;
    wasReady = isReady;
    if (isReady) hooks.onReady();
    else hooks.onNotReady();
  };

  const record = (entry: Omit<ConsoleEntry, 't'>) => {
    appendJsonl(CONSOLE_LOG, { t: new Date().toISOString(), ...entry });
    const reloaded = RELOADED.exec(entry.text);
    if (reloaded) logEvent('hot', { plugin: reloaded[1] });
    else if (HOT_FAILED.test(entry.text)) {
      logEvent('hot-failed', { text: hotError ? `${entry.text}\n${hotError}` : entry.text });
      hotError = '';
    }
  };

  async function pollReady(id: string, session: CdpSession) {
    while (sessions.get(id) === session && !ready.has(id)) {
      try {
        if (await evaluate<boolean>(session, READY_EXPRESSION, 5_000)) {
          ready.add(id);
          update();
          return;
        }
      } catch {}
      await sleep(500);
    }
  }

  async function attach(id: string, url: string) {
    let session: CdpSession;
    try {
      session = await CdpSession.connect(url);
    } catch {
      return;
    }
    sessions.set(id, session);
    updateMain();
    const target = id.slice(0, 8);
    session.on('Runtime.consoleAPICalled', (p) => record({ level: p.type, text: consoleText(p.args), target }));
    session.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails;
      const text = (d.exception?.description ?? d.text ?? '').slice(0, MAX_TEXT);
      const urls = [d.url, ...(d.stackTrace?.callFrames ?? []).map((frame: { url: string }) => frame.url)];
      if (urls.some((source) => source?.startsWith(HOT_URL))) hotError = text;
      record({ level: 'exception', text, target });
    });
    session.on('Runtime.executionContextsCleared', () => {
      if (ready.delete(id)) update();
      void pollReady(id, session);
    });
    void session.closed.then(() => {
      sessions.delete(id);
      updateMain();
      if (ready.delete(id)) update();
    });
    try {
      await session.send('Runtime.enable');
    } catch {}
    void pollReady(id, session);
  }

  void (async () => {
    for (;;) {
      try {
        for (const page of slackPages(await listTargets(port))) {
          if (!sessions.has(page.id)) await attach(page.id, page.webSocketDebuggerUrl!);
        }
      } catch {}
      await sleep(1_000);
    }
  })();
}
