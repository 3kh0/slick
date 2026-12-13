// End-to-end desktop performance benchmark for Slick vs stock Slack over CDP.
// Measures boot/reload, channel switching, virtual-list scrolling, message row
// hover, quick switcher, window resize, idle overhead, and memory footprint
// inside the same visible Electron window using CDP Performance, Tracing, and
// V8 CPU Profiler. Never reads or logs message content; performs no outward actions.
//
// Usage:
//   node scripts/bench/desktop-perf.ts [--cdp http://127.0.0.1:9229]
//     [--mode both|stock|slick] [--runs 2] [--channels 8] [--profile]
//     [--out work/bench-result.json] [--compare work/baseline.json]
//   node scripts/bench/desktop-perf.ts --compare-files base.json cand.json

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

type Mode = 'stock' | 'slick';

interface CdpTarget {
  id: string;
  title: string;
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

interface TraceEvent {
  name: string;
  cat?: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: Record<string, unknown>;
}

interface TraceSummary {
  recalcStyleEvents: number;
  recalcStyleMs: number;
  elementsRestyled: number;
  layoutEvents: number;
  layoutMs: number;
  layoutDirtyObjects: number;
  paintEvents: number;
  paintMs: number;
  longTasks50ms: number;
  totalBlockingMs: number;
  maxTaskMs: number;
}

interface MetricsDelta {
  wallMs: number;
  scriptMs: number;
  v8CompileMs: number;
  recalcStyleMs: number;
  recalcStyleCount: number;
  layoutMs: number;
  layoutCount: number;
  taskMs: number;
  threadMs: number;
}

interface CpuHotspot {
  functionName: string;
  url: string;
  line: number;
  selfMs: number;
  pct: number;
}

interface FrameStats {
  frames: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  over16ms: number;
  over33ms: number;
}

interface BootResult {
  reloadToInteractiveMs: number;
  domContentLoadedMs: number;
  fcpMs: number;
  longTasks50ms: number;
  totalBlockingMs: number;
  metrics: MetricsDelta;
  trace: TraceSummary;
}

interface ChannelSwitchResult {
  switches: number;
  latencyMedianMs: number;
  latencyP95Ms: number;
  latencyMaxMs: number;
  latencyMeanMs: number;
  perSwitchScriptMs: number;
  perSwitchRecalcMs: number;
  perSwitchLayoutMs: number;
  perSwitchElementsRestyled: number;
  metrics: MetricsDelta;
  trace: TraceSummary;
  hotspots?: CpuHotspot[];
}

interface ScrollResult {
  ticks: number;
  frames: FrameStats;
  metrics: MetricsDelta;
  trace: TraceSummary;
  hotspots?: CpuHotspot[];
}

interface HoverResult {
  targets: number;
  frames: FrameStats;
  metrics: MetricsDelta;
  trace: TraceSummary;
  hotspots?: CpuHotspot[];
}

interface QuickSwitcherResult {
  cycles: number;
  openMedianMs: number;
  filterMedianMs: number;
  closeMedianMs: number;
  metrics: MetricsDelta;
  trace: TraceSummary;
  hotspots?: CpuHotspot[];
}

interface ResizeResult {
  steps: number;
  frames: FrameStats;
  metrics: MetricsDelta;
  trace: TraceSummary;
  hotspots?: CpuHotspot[];
}

interface IdleResult {
  durationMs: number;
  metrics: MetricsDelta;
  trace: TraceSummary;
  hotspots?: CpuHotspot[];
}

interface MemorySnapshot {
  jsHeapUsedMB: number;
  jsHeapTotalMB: number;
  nodes: number;
  layoutObjects: number;
  jsEventListeners: number;
  documents: number;
  stylesheets: number;
  activeStylesheets: number;
  cssRules: number;
}

interface RunResult {
  mode: Mode;
  runIndex: number;
  slickActive: boolean;
  enabledPlugins: string[];
  boot?: BootResult;
  channelSwitch: ChannelSwitchResult;
  scroll: ScrollResult;
  hover: HoverResult;
  quickSwitcher: QuickSwitcherResult;
  resize: ResizeResult;
  idle: IdleResult;
  memory: MemorySnapshot;
}

interface ModeAggregate {
  mode: Mode;
  runs: RunResult[];
  summary: Record<string, number>;
  topHotspots: Record<string, CpuHotspot[]>;
}

interface BenchReport {
  timestamp: string;
  cdpUrl: string;
  channelsUsed: number;
  runsPerMode: number;
  results: Partial<Record<Mode, ModeAggregate>>;
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
        result?: unknown;
        error?: { message?: string };
      };
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP error'));
          else entry.resolve(msg.result);
        }
        return;
      }
      if (msg.method) {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const handler of handlers) handler(msg.params ?? {});
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error(`WebSocket failed: ${wsUrl}`)), { once: true });
    });
    return new CdpClient(ws);
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  async eval<T>(expression: string, awaitPromise = false): Promise<T> {
    const res = await this.send<{
      result?: { value?: T; description?: string };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    }>('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'Runtime.evaluate error',
      );
    }
    return res.result?.value as T;
  }

  close(): void {
    this.ws.close();
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

const round = (n: number, digits = 2) => Number(n.toFixed(digits));

async function getPerfMetrics(cdp: CdpClient): Promise<Map<string, number>> {
  const { metrics } = await cdp.send<{ metrics: { name: string; value: number }[] }>('Performance.getMetrics');
  return new Map(metrics.map((m) => [m.name, m.value]));
}

function diffMetrics(before: Map<string, number>, after: Map<string, number>, wallMs: number): MetricsDelta {
  const delta = (key: string) => Math.max(0, (after.get(key) ?? 0) - (before.get(key) ?? 0));
  return {
    wallMs: round(wallMs, 1),
    scriptMs: round(delta('ScriptDuration') * 1000, 2),
    v8CompileMs: round(delta('V8CompileDuration') * 1000, 2),
    recalcStyleMs: round(delta('RecalcStyleDuration') * 1000, 2),
    recalcStyleCount: Math.round(delta('RecalcStyleCount')),
    layoutMs: round(delta('LayoutDuration') * 1000, 2),
    layoutCount: Math.round(delta('LayoutCount')),
    taskMs: round(delta('TaskDuration') * 1000, 2),
    threadMs: round(delta('ThreadTime') * 1000, 2),
  };
}

function summarizeTrace(events: TraceEvent[]): TraceSummary {
  let recalcStyleEvents = 0;
  let recalcStyleUs = 0;
  let elementsRestyled = 0;
  let layoutEvents = 0;
  let layoutUs = 0;
  let layoutDirtyObjects = 0;
  let paintEvents = 0;
  let paintUs = 0;
  let longTasks50ms = 0;
  let totalBlockingMs = 0;
  let maxTaskMs = 0;

  for (const ev of events) {
    if (ev.ph !== 'X') continue;
    const durUs = ev.dur ?? 0;
    const data = (ev.args?.data ?? ev.args?.endData ?? ev.args) as Record<string, unknown> | undefined;

    if (ev.name === 'UpdateLayoutTree' || ev.name === 'RecalculateStyles') {
      recalcStyleEvents++;
      recalcStyleUs += durUs;
      const count = Number(ev.args?.elementCount ?? data?.elementCount ?? 0);
      if (Number.isFinite(count)) elementsRestyled += count;
    } else if (ev.name === 'Layout') {
      layoutEvents++;
      layoutUs += durUs;
      const dirty = Number(
        (ev.args?.beginData as Record<string, unknown> | undefined)?.dirtyObjects ?? data?.dirtyObjects ?? 0,
      );
      if (Number.isFinite(dirty)) layoutDirtyObjects += dirty;
    } else if (ev.name === 'Paint') {
      paintEvents++;
      paintUs += durUs;
    } else if (ev.name === 'RunTask') {
      const ms = durUs / 1000;
      if (ms > maxTaskMs) maxTaskMs = ms;
      if (ms > 50) {
        longTasks50ms++;
        totalBlockingMs += ms - 50;
      }
    }
  }

  return {
    recalcStyleEvents,
    recalcStyleMs: round(recalcStyleUs / 1000, 2),
    elementsRestyled,
    layoutEvents,
    layoutMs: round(layoutUs / 1000, 2),
    layoutDirtyObjects,
    paintEvents,
    paintMs: round(paintUs / 1000, 2),
    longTasks50ms,
    totalBlockingMs: round(totalBlockingMs, 2),
    maxTaskMs: round(maxTaskMs, 2),
  };
}

async function withTrace<T>(
  cdp: CdpClient,
  categories: string,
  fn: () => Promise<T>,
): Promise<{ result: T; trace: TraceSummary }> {
  const events: TraceEvent[] = [];
  const offData = cdp.on('Tracing.dataCollected', (params) => {
    const chunk = params.value as TraceEvent[] | undefined;
    if (chunk) events.push(...chunk);
  });
  let resolveComplete!: () => void;
  const completePromise = new Promise<void>((r) => (resolveComplete = r));
  const offComplete = cdp.on('Tracing.tracingComplete', () => resolveComplete());

  await cdp.send('Tracing.start', {
    categories,
    transferMode: 'ReportEvents',
  });
  try {
    const result = await fn();
    await cdp.send('Tracing.end');
    await Promise.race([completePromise, sleep(10_000)]);
    return { result, trace: summarizeTrace(events) };
  } finally {
    offData();
    offComplete();
  }
}

interface RawCpuProfile {
  nodes: {
    id: number;
    callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  }[];
  samples?: number[];
  timeDeltas?: number[];
}

function summarizeCpuProfile(profile: RawCpuProfile, topN = 12): CpuHotspot[] {
  const nodeMap = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  const selfUs = new Map<string, { functionName: string; url: string; line: number; us: number }>();
  const samples = profile.samples ?? [];
  const deltas = profile.timeDeltas ?? [];
  let totalUs = 0;

  for (let i = 0; i < samples.length; i++) {
    const dt = deltas[i] ?? 0;
    const frame = nodeMap.get(samples[i]);
    if (!frame) continue;
    const name = frame.functionName || '(anonymous)';
    if (name === '(idle)' || name === '(program)' || name === '(garbage collector)') continue;
    totalUs += dt;
    const shortUrl = frame.url ? (frame.url.split('/').pop()?.split('?')[0] ?? frame.url) : '(native)';
    const key = `${name}@${shortUrl}:${frame.lineNumber}`;
    const existing = selfUs.get(key);
    if (existing) existing.us += dt;
    else selfUs.set(key, { functionName: name, url: shortUrl, line: frame.lineNumber, us: dt });
  }

  if (totalUs <= 0) return [];
  return [...selfUs.values()]
    .toSorted((a, b) => b.us - a.us)
    .slice(0, topN)
    .map((entry) => ({
      functionName: entry.functionName,
      url: entry.url,
      line: entry.line,
      selfMs: round(entry.us / 1000, 2),
      pct: round((entry.us / totalUs) * 100, 1),
    }));
}

async function withProfile<T>(
  cdp: CdpClient,
  enabled: boolean,
  fn: () => Promise<T>,
): Promise<{ result: T; hotspots?: CpuHotspot[] }> {
  if (!enabled) return { result: await fn() };
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  try {
    const result = await fn();
    const { profile } = await cdp.send<{ profile: RawCpuProfile }>('Profiler.stop');
    return { result, hotspots: summarizeCpuProfile(profile) };
  } finally {
    await cdp.send('Profiler.disable').catch(() => {});
  }
}

async function startFrameRecorder(cdp: CdpClient): Promise<void> {
  await cdp.eval(`(() => {
    window.__benchFrames = [];
    window.__benchRecording = true;
    let last = performance.now();
    function tick(now) {
      if (!window.__benchRecording) return;
      window.__benchFrames.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })()`);
}

async function stopFrameRecorder(cdp: CdpClient): Promise<FrameStats> {
  const raw = await cdp.eval<number[]>(`(() => {
    window.__benchRecording = false;
    const frames = (window.__benchFrames || []).slice(1);
    delete window.__benchFrames;
    return frames;
  })()`);
  return {
    frames: raw.length,
    p50Ms: round(percentile(raw, 50), 2),
    p95Ms: round(percentile(raw, 95), 2),
    p99Ms: round(percentile(raw, 99), 2),
    maxMs: round(raw.length ? Math.max(...raw) : 0, 2),
    over16ms: raw.filter((dt) => dt > 16.7).length,
    over33ms: raw.filter((dt) => dt > 33.3).length,
  };
}

async function waitForWorkspaceReady(cdp: CdpClient, expectSlick: boolean, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ready = await cdp.eval<boolean>(`(() => {
        const hasChannels = document.querySelectorAll('[data-qa-channel-sidebar-channel-id]').length >= 3;
        const hasList = !!document.querySelector('.c-virtual_list');
        if (!hasChannels || !hasList) return false;
        if (${expectSlick}) {
          const info = window.__slickPluginManager?.info?.();
          return Array.isArray(info) && info.length > 0;
        }
        return true;
      })()`);
      if (ready) {
        // Wait for two paint frames so layout and initial observers settle.
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`, true);
        return;
      }
    } catch {
      // Page is mid-navigation; retry.
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for Slack workspace (expectSlick=${expectSlick})`);
}

async function verifyVisible(cdp: CdpClient): Promise<void> {
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const vis = await cdp.eval<string>('document.visibilityState');
  if (vis !== 'visible') {
    throw new Error(`Benchmark window is not visible (visibilityState=${vis}); numbers would be invalid.`);
  }
}

async function measureBoot(cdp: CdpClient, mode: Mode): Promise<BootResult> {
  await cdp.send('Page.enable');
  if (mode === 'stock') {
    await cdp.eval(`sessionStorage.setItem('slick:preload-recovery', '1')`);
  } else {
    await cdp.eval(`sessionStorage.removeItem('slick:preload-recovery')`);
  }

  // Inject a long-task observer as early as possible on the next document.
  const { identifier } = await cdp.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__benchLongTasks = [];
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) window.__benchLongTasks.push(e.duration);
        }).observe({ type: 'longtask', buffered: true });
      } catch {}
    })();`,
  });

  try {
    const startWall = performance.now();
    const { trace } = await withTrace(cdp, 'devtools.timeline', async () => {
      await cdp.send('Page.reload', { ignoreCache: false });
      await sleep(300);
      await waitForWorkspaceReady(cdp, mode === 'slick');
    });
    const reloadToInteractiveMs = performance.now() - startWall;
    const after = await getPerfMetrics(cdp);
    // Performance.getMetrics resets on navigation, so use absolute post-reload counters.
    const metrics = diffMetrics(new Map(), after, reloadToInteractiveMs);

    const timings = await cdp.eval<{
      domContentLoadedMs: number;
      fcpMs: number;
      longTasks: number[];
    }>(`(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return {
        domContentLoadedMs: nav ? nav.domContentLoadedEventEnd : 0,
        fcpMs: fcp ? fcp.startTime : 0,
        longTasks: Array.isArray(window.__benchLongTasks) ? window.__benchLongTasks : [],
      };
    })()`);

    // Allow Snappy's deferred CSSOM pass (workspace mount + 1s settle) to finish before interaction benchmarks.
    await sleep(2200);

    const longTasks50ms = timings.longTasks.filter((d) => d > 50).length;
    const totalBlockingMs = timings.longTasks.reduce((sum, d) => sum + Math.max(0, d - 50), 0);

    return {
      reloadToInteractiveMs: round(reloadToInteractiveMs, 1),
      domContentLoadedMs: round(timings.domContentLoadedMs, 1),
      fcpMs: round(timings.fcpMs, 1),
      longTasks50ms,
      totalBlockingMs: round(totalBlockingMs, 1),
      metrics,
      trace,
    };
  } finally {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
  }
}

async function getVisibleChannels(cdp: CdpClient, maxCount: number): Promise<string[]> {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const found = await cdp.eval<string[]>(`(() => {
      const seen = new Set();
      const out = [];
      for (const el of document.querySelectorAll('[data-qa-channel-sidebar-channel-id]')) {
        const id = el.getAttribute('data-qa-channel-sidebar-channel-id');
        const type = el.getAttribute('data-qa-channel-sidebar-channel-type');
        if (!id || seen.has(id)) continue;
        if (type && type !== 'channel' && type !== 'private' && type !== 'im') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 16 || r.top < 80 || r.bottom > window.innerHeight - 20) continue;
        seen.add(id);
        out.push(id);
        if (out.length >= ${maxCount}) break;
      }
      return out;
    })()`);
    if (found.length >= 2) return found;
    await sleep(250);
  }
  return [];
}

async function clickAt(cdp: CdpClient, x: number, y: number): Promise<void> {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickSidebarChannel(cdp: CdpClient, channelId: string): Promise<boolean> {
  const pos = await cdp.eval<{ x: number; y: number } | null>(`(() => {
    let el = document.querySelector('[data-qa-channel-sidebar-channel-id=' + ${JSON.stringify(channelId)} + ']');
    if (!el) {
      const sc = document.querySelector('.p-channel_sidebar .c-scrollbar__hider');
      if (sc) sc.scrollTop = 0;
      el = document.querySelector('[data-qa-channel-sidebar-channel-id=' + ${JSON.stringify(channelId)} + ']');
    }
    if (!el) return null;
    const r0 = el.getBoundingClientRect();
    if (r0.top < 80 || r0.bottom > window.innerHeight - 20) {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    const r = el.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return null;
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!pos) return false;
  await clickAt(cdp, pos.x, pos.y);
  return true;
}

async function measureChannelSwitches(
  cdp: CdpClient,
  channels: string[],
  profile: boolean,
): Promise<ChannelSwitchResult> {
  // Warm up each channel once so Slack caches message history (eliminating network variance).
  for (const id of channels) {
    await clickSidebarChannel(cdp, id);
    await sleep(300);
  }
  await sleep(350);

  const sequence = [...channels, ...channels];
  const latencies: number[] = [];

  const before = await getPerfMetrics(cdp);
  const startWall = performance.now();
  const { result: profRes, trace } = await withTrace(cdp, 'devtools.timeline', async () =>
    withProfile(cdp, profile, async () => {
      for (const id of sequence) {
        const t0 = performance.now();
        const clicked = await clickSidebarChannel(cdp, id);
        if (!clicked) continue;
        // Wait until URL reflects the channel + two rAF frames for full render & paint.
        const waitDeadline = performance.now() + 2500;
        while (performance.now() < waitDeadline) {
          const matched = await cdp.eval<boolean>(
            `location.pathname.includes(${JSON.stringify(id)}) && !!document.querySelector('.c-virtual_list.c-message_list')`,
          );
          if (matched) break;
          await sleep(16);
        }
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`, true);
        latencies.push(performance.now() - t0);
        await sleep(50);
      }
    }),
  );
  const wallMs = performance.now() - startWall;
  const after = await getPerfMetrics(cdp);
  const metrics = diffMetrics(before, after, wallMs);
  const switches = Math.max(1, latencies.length);

  return {
    switches,
    latencyMedianMs: round(median(latencies), 2),
    latencyP95Ms: round(percentile(latencies, 95), 2),
    latencyMaxMs: round(latencies.length ? Math.max(...latencies) : 0, 2),
    latencyMeanMs: round(mean(latencies), 2),
    perSwitchScriptMs: round(metrics.scriptMs / switches, 2),
    perSwitchRecalcMs: round(metrics.recalcStyleMs / switches, 2),
    perSwitchLayoutMs: round(metrics.layoutMs / switches, 2),
    perSwitchElementsRestyled: round(trace.elementsRestyled / switches, 1),
    metrics,
    trace,
    hotspots: profRes.hotspots,
  };
}

async function selectBusiestChannel(cdp: CdpClient, channels: string[], pinnedId?: string): Promise<string> {
  if (pinnedId) {
    await clickSidebarChannel(cdp, pinnedId);
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const ok = await cdp.eval<boolean>(`!!document.querySelector('.c-virtual_list.c-message_list')`);
      if (ok) break;
      await sleep(50);
    }
    await sleep(300);
    return pinnedId;
  }
  let best = channels[0];
  let bestCount = -1;
  for (const id of channels.slice(0, 6)) {
    await clickSidebarChannel(cdp, id);
    await sleep(300);
    const count = await cdp.eval<number>(
      `document.querySelectorAll('.c-virtual_list.c-message_list .c-virtual_list__item').length`,
    );
    if (count > bestCount) {
      bestCount = count;
      best = id;
    }
  }
  await clickSidebarChannel(cdp, best);
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const ok = await cdp.eval<boolean>(`!!document.querySelector('.c-virtual_list.c-message_list')`);
    if (ok) break;
    await sleep(50);
  }
  await sleep(300);
  return best;
}

async function measureScroll(cdp: CdpClient, profile: boolean): Promise<ScrollResult> {
  const box = await cdp.eval<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector('.c-virtual_list.c-message_list');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!box) throw new Error('Message list not found for scroll benchmark');

  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await sleep(100);

  const ticks = 48;
  await startFrameRecorder(cdp);
  const before = await getPerfMetrics(cdp);
  const startWall = performance.now();

  const { result: profRes, trace } = await withTrace(cdp, 'devtools.timeline', async () =>
    withProfile(cdp, profile, async () => {
      // Scroll up 24 ticks, then back down 24 ticks (~30ms cadence).
      for (let i = 0; i < ticks; i++) {
        const deltaY = i < ticks / 2 ? -240 : 240;
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: box.x,
          y: box.y,
          deltaX: 0,
          deltaY,
        });
        await sleep(25);
      }
      await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`, true);
    }),
  );

  const wallMs = performance.now() - startWall;
  const after = await getPerfMetrics(cdp);
  const frames = await stopFrameRecorder(cdp);

  return {
    ticks,
    frames,
    metrics: diffMetrics(before, after, wallMs),
    trace,
    hotspots: profRes.hotspots,
  };
}

async function measureHover(cdp: CdpClient, profile: boolean): Promise<HoverResult> {
  const points = await cdp.eval<{ x: number; y: number }[]>(`(() => {
    const list = document.querySelector('.c-virtual_list.c-message_list');
    if (!list) return [];
    const lr = list.getBoundingClientRect();
    const pts = [];
    for (const item of list.querySelectorAll('.c-virtual_list__item')) {
      const r = item.getBoundingClientRect();
      if (r.height < 20 || r.top < lr.top + 8 || r.bottom > lr.bottom - 8) continue;
      pts.push({ x: Math.round(r.left + Math.min(260, r.width * 0.4)), y: Math.round(r.top + r.height / 2) });
    }
    return pts;
  })()`);

  const sweep = [...points, ...points.toReversed(), ...points];
  await startFrameRecorder(cdp);
  const before = await getPerfMetrics(cdp);
  const startWall = performance.now();

  const { result: profRes, trace } = await withTrace(cdp, 'devtools.timeline', async () =>
    withProfile(cdp, profile, async () => {
      for (const pt of sweep) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
        await sleep(35);
      }
      // Move pointer out to clean hover state.
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`, true);
    }),
  );

  const wallMs = performance.now() - startWall;
  const after = await getPerfMetrics(cdp);
  const frames = await stopFrameRecorder(cdp);

  return {
    targets: sweep.length,
    frames,
    metrics: diffMetrics(before, after, wallMs),
    trace,
    hotspots: profRes.hotspots,
  };
}

async function measureQuickSwitcher(cdp: CdpClient, profile: boolean): Promise<QuickSwitcherResult> {
  const cycles = 5;
  const openTimes: number[] = [];
  const filterTimes: number[] = [];
  const closeTimes: number[] = [];

  const before = await getPerfMetrics(cdp);
  const startWall = performance.now();

  const { result: profRes, trace } = await withTrace(cdp, 'devtools.timeline', async () =>
    withProfile(cdp, profile, async () => {
      for (let i = 0; i < cycles; i++) {
        const tOpen = performance.now();
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'k',
          code: 'KeyK',
          windowsVirtualKeyCode: 75,
          modifiers: 2, // Ctrl on Linux
        });
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'k',
          code: 'KeyK',
          windowsVirtualKeyCode: 75,
          modifiers: 2,
        });
        const openDeadline = performance.now() + 2000;
        while (performance.now() < openDeadline) {
          const isOpen = await cdp.eval<boolean>(
            `!!document.querySelector('[data-qa="focusable_search_input"], .c-search_modal__input, [role="dialog"] [contenteditable="true"], [role="dialog"] input')`,
          );
          if (isOpen) break;
          await sleep(10);
        }
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => r(true)))`, true);
        openTimes.push(performance.now() - tOpen);

        const tFilter = performance.now();
        await cdp.send('Input.insertText', { text: 'gen' });
        await sleep(120);
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`, true);
        filterTimes.push(performance.now() - tFilter);

        const tClose = performance.now();
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
        });
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
        });
        await sleep(80);
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => r(true)))`, true);
        closeTimes.push(performance.now() - tClose);
        await sleep(60);
      }
    }),
  );

  const wallMs = performance.now() - startWall;
  const after = await getPerfMetrics(cdp);

  return {
    cycles,
    openMedianMs: round(median(openTimes), 2),
    filterMedianMs: round(median(filterTimes), 2),
    closeMedianMs: round(median(closeTimes), 2),
    metrics: diffMetrics(before, after, wallMs),
    trace,
    hotspots: profRes.hotspots,
  };
}

async function measureResize(cdp: CdpClient, profile: boolean): Promise<ResizeResult> {
  const { width: baseWidth, height: baseHeight } = await cdp.eval<{ width: number; height: number }>(
    `({ width: window.innerWidth, height: window.innerHeight })`,
  );

  const widths: number[] = [];
  for (let i = 1; i <= 8; i++) widths.push(Math.max(760, baseWidth - i * 24));
  for (let i = 7; i >= 0; i--) widths.push(Math.max(760, baseWidth - i * 24));

  await startFrameRecorder(cdp);
  const before = await getPerfMetrics(cdp);
  const startWall = performance.now();

  const { result: profRes, trace } = await withTrace(cdp, 'devtools.timeline', async () =>
    withProfile(cdp, profile, async () => {
      try {
        for (const width of widths) {
          await cdp.send('Emulation.setDeviceMetricsOverride', {
            width,
            height: baseHeight,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await sleep(32);
        }
        // Let Snappy's 150ms quiet window release and settle cleanly.
        await sleep(300);
        await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`, true);
      } finally {
        await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
        await sleep(100);
      }
    }),
  );

  const wallMs = performance.now() - startWall;
  const after = await getPerfMetrics(cdp);
  const frames = await stopFrameRecorder(cdp);

  return {
    steps: widths.length,
    frames,
    metrics: diffMetrics(before, after, wallMs),
    trace,
    hotspots: profRes.hotspots,
  };
}

async function measureIdle(cdp: CdpClient, durationMs: number, profile: boolean): Promise<IdleResult> {
  await sleep(300);
  const before = await getPerfMetrics(cdp);
  const startWall = performance.now();

  const { result: profRes, trace } = await withTrace(cdp, 'devtools.timeline', async () =>
    withProfile(cdp, profile, async () => {
      await sleep(durationMs);
    }),
  );

  const wallMs = performance.now() - startWall;
  const after = await getPerfMetrics(cdp);

  return {
    durationMs,
    metrics: diffMetrics(before, after, wallMs),
    trace,
    hotspots: profRes.hotspots,
  };
}

async function captureMemory(cdp: CdpClient): Promise<MemorySnapshot> {
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  await sleep(100);
  const m = await getPerfMetrics(cdp);
  const css = await cdp.eval<{ stylesheets: number; activeStylesheets: number; cssRules: number }>(`(() => {
    let active = 0;
    let rules = 0;
    for (const s of document.styleSheets) {
      if (!s.disabled) active++;
      try { rules += s.cssRules.length; } catch {}
    }
    return { stylesheets: document.styleSheets.length, activeStylesheets: active, cssRules: rules };
  })()`);
  return {
    jsHeapUsedMB: round((m.get('JSHeapUsedSize') ?? 0) / (1024 * 1024), 2),
    jsHeapTotalMB: round((m.get('JSHeapTotalSize') ?? 0) / (1024 * 1024), 2),
    nodes: Math.round(m.get('Nodes') ?? 0),
    layoutObjects: Math.round(m.get('LayoutObjects') ?? 0),
    jsEventListeners: Math.round(m.get('JSEventListeners') ?? 0),
    documents: Math.round(m.get('Documents') ?? 0),
    ...css,
  };
}

function flattenRun(r: RunResult): Record<string, number> {
  const flat: Record<string, number> = {
    'switch.medianMs': r.channelSwitch.latencyMedianMs,
    'switch.p95Ms': r.channelSwitch.latencyP95Ms,
    'switch.scriptMs/sw': r.channelSwitch.perSwitchScriptMs,
    'switch.recalcMs/sw': r.channelSwitch.perSwitchRecalcMs,
    'switch.layoutMs/sw': r.channelSwitch.perSwitchLayoutMs,
    'switch.restyled/sw': r.channelSwitch.perSwitchElementsRestyled,
    'switch.tbtMs': r.channelSwitch.trace.totalBlockingMs,
    'scroll.frameP95Ms': r.scroll.frames.p95Ms,
    'scroll.frameMaxMs': r.scroll.frames.maxMs,
    'scroll.over16ms': r.scroll.frames.over16ms,
    'scroll.scriptMs': r.scroll.metrics.scriptMs,
    'scroll.recalcMs': r.scroll.metrics.recalcStyleMs,
    'scroll.restyled': r.scroll.trace.elementsRestyled,
    'hover.frameP95Ms': r.hover.frames.p95Ms,
    'hover.scriptMs': r.hover.metrics.scriptMs,
    'hover.recalcMs': r.hover.metrics.recalcStyleMs,
    'hover.restyled': r.hover.trace.elementsRestyled,
    'qs.openMedianMs': r.quickSwitcher.openMedianMs,
    'qs.filterMedianMs': r.quickSwitcher.filterMedianMs,
    'qs.scriptMs': r.quickSwitcher.metrics.scriptMs,
    'qs.recalcMs': r.quickSwitcher.metrics.recalcStyleMs,
    'qs.restyled': r.quickSwitcher.trace.elementsRestyled,
    'resize.frameP95Ms': r.resize.frames.p95Ms,
    'resize.frameMaxMs': r.resize.frames.maxMs,
    'resize.scriptMs': r.resize.metrics.scriptMs,
    'resize.layoutMs': r.resize.metrics.layoutMs,
    'resize.recalcMs': r.resize.metrics.recalcStyleMs,
    'resize.restyled': r.resize.trace.elementsRestyled,
    'idle.scriptMs': r.idle.metrics.scriptMs,
    'idle.taskMs': r.idle.metrics.taskMs,
    'idle.recalcCount': r.idle.metrics.recalcStyleCount,
    'mem.heapUsedMB': r.memory.jsHeapUsedMB,
    'mem.nodes': r.memory.nodes,
    'mem.listeners': r.memory.jsEventListeners,
    'mem.cssRules': r.memory.cssRules,
  };
  if (r.boot) {
    flat['boot.interactiveMs'] = r.boot.reloadToInteractiveMs;
    flat['boot.dclMs'] = r.boot.domContentLoadedMs;
    flat['boot.fcpMs'] = r.boot.fcpMs;
    flat['boot.tbtMs'] = r.boot.totalBlockingMs;
    flat['boot.scriptMs'] = r.boot.metrics.scriptMs;
    flat['boot.recalcMs'] = r.boot.metrics.recalcStyleMs;
    flat['boot.restyled'] = r.boot.trace.elementsRestyled;
  }
  return flat;
}

function aggregateRuns(mode: Mode, runs: RunResult[]): ModeAggregate {
  const flats = runs.map(flattenRun);
  const keys = Object.keys(flats[0] ?? {});
  const summary: Record<string, number> = {};
  for (const key of keys) {
    summary[key] = round(median(flats.map((f) => f[key]).filter((v) => v !== undefined)), 2);
  }
  const last = runs.at(-1);
  const topHotspots: Record<string, CpuHotspot[]> = {};
  if (last?.channelSwitch.hotspots) topHotspots.channelSwitch = last.channelSwitch.hotspots;
  if (last?.scroll.hotspots) topHotspots.scroll = last.scroll.hotspots;
  if (last?.hover.hotspots) topHotspots.hover = last.hover.hotspots;
  if (last?.quickSwitcher.hotspots) topHotspots.quickSwitcher = last.quickSwitcher.hotspots;
  if (last?.resize.hotspots) topHotspots.resize = last.resize.hotspots;
  if (last?.idle.hotspots) topHotspots.idle = last.idle.hotspots;

  return { mode, runs, summary, topHotspots };
}

function printComparisonTable(
  labelA: string,
  a: Record<string, number>,
  labelB: string,
  b: Record<string, number>,
): void {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const header = `${'Metric'.padEnd(24)} | ${labelA.padStart(11)} | ${labelB.padStart(11)} | ${'Delta'.padStart(11)} | ${'Change'.padStart(9)}`;
  console.log('\n' + header);
  console.log('-'.repeat(header.length));
  for (const key of keys) {
    const va = a[key];
    const vb = b[key];
    if (va === undefined || vb === undefined) continue;
    const diff = vb - va;
    const pct = va > 0 ? ((vb - va) / va) * 100 : 0;
    const sign = diff > 0 ? '+' : '';
    const pctStr = va > 0 ? `${sign}${pct.toFixed(1)}%` : 'n/a';
    console.log(
      `${key.padEnd(24)} | ${String(va).padStart(11)} | ${String(vb).padStart(11)} | ${(sign + round(diff, 2)).padStart(11)} | ${pctStr.padStart(9)}`,
    );
  }
}

function printSingleTable(label: string, summary: Record<string, number>): void {
  const header = `${'Metric'.padEnd(24)} | ${label.padStart(11)}`;
  console.log('\n' + header);
  console.log('-'.repeat(header.length));
  for (const [key, value] of Object.entries(summary)) {
    console.log(`${key.padEnd(24)} | ${String(value).padStart(11)}`);
  }
}

function printHotspots(mode: Mode, topHotspots: Record<string, CpuHotspot[]>): void {
  const entries = Object.entries(topHotspots);
  if (!entries.length) return;
  console.log(`\n=== Top CPU Hotspots (${mode}) ===`);
  for (const [scenario, list] of entries) {
    if (!list.length) continue;
    console.log(`\n[${scenario}]`);
    for (const h of list.slice(0, 8)) {
      console.log(
        `  ${String(h.selfMs + 'ms').padStart(9)} (${String(h.pct + '%').padStart(5)})  ${h.functionName}  [${h.url}:${h.line}]`,
      );
    }
  }
}

function parseArgs(argv: string[]) {
  const args = {
    cdp: 'http://127.0.0.1:9229',
    mode: 'both' as 'both' | Mode,
    runs: 2,
    channels: 8,
    profile: false,
    skipBoot: false,
    out: '',
    compare: '',
    compareFiles: [] as string[],
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--cdp') args.cdp = argv[++i];
    else if (flag === '--mode') args.mode = argv[++i] as 'both' | Mode;
    else if (flag === '--runs') args.runs = Math.max(1, Number(argv[++i]));
    else if (flag === '--channels') args.channels = Math.max(2, Number(argv[++i]));
    else if (flag === '--profile') args.profile = true;
    else if (flag === '--skip-boot') args.skipBoot = true;
    else if (flag === '--out') args.out = argv[++i];
    else if (flag === '--compare') args.compare = argv[++i];
    else if (flag === '--compare-files') {
      args.compareFiles = [argv[++i], argv[++i]];
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.compareFiles.length === 2) {
    const [rawA, rawB] = await Promise.all(args.compareFiles.map((f) => readFile(f, 'utf8')));
    const repA = JSON.parse(rawA) as BenchReport;
    const repB = JSON.parse(rawB) as BenchReport;
    const aggA = repA.results.slick ?? repA.results.stock;
    const aggB = repB.results.slick ?? repB.results.stock;
    if (!aggA || !aggB) throw new Error('Missing results in comparison files');
    printComparisonTable(
      path.basename(args.compareFiles[0]),
      aggA.summary,
      path.basename(args.compareFiles[1]),
      aggB.summary,
    );
    return;
  }

  const targets = (await (await fetch(`${args.cdp}/json/list`)).json()) as CdpTarget[];
  const page = targets.find((t) => t.type === 'page' && t.url.includes('app.slack.com/client'));
  if (!page) throw new Error(`No Slack client target found at ${args.cdp}/json/list`);

  const cdp = await CdpClient.connect(page.webSocketDebuggerUrl);

  const modes: Mode[] = args.mode === 'both' ? ['stock', 'slick'] : [args.mode];
  const report: BenchReport = {
    timestamp: new Date().toISOString(),
    cdpUrl: args.cdp,
    channelsUsed: 0,
    runsPerMode: args.runs,
    results: {},
  };

  let pinnedChannels: string[] | undefined;
  let pinnedScrollChannel: string | undefined;
  const runsByMode: Record<Mode, RunResult[]> = { stock: [], slick: [] };

  try {
    await cdp.send('Performance.enable');
    await verifyVisible(cdp);

    // Interleave modes per round (stock -> slick -> stock -> slick) so host CPU
    // load drift cancels out cleanly in paired A/B comparisons.
    for (let runIndex = 1; runIndex <= args.runs; runIndex++) {
      for (const mode of modes) {
        console.error(`[bench] mode=${mode} run=${runIndex}/${args.runs}...`);

        let boot: BootResult | undefined;
        if (!args.skipBoot) {
          boot = await measureBoot(cdp, mode);
          await verifyVisible(cdp);
        }

        const stateInfo = await cdp.eval<{ slickActive: boolean; enabledPlugins: string[] }>(`(() => {
          const info = window.__slickPluginManager?.info?.();
          return {
            slickActive: Array.isArray(info),
            enabledPlugins: Array.isArray(info) ? info.filter(p => p.running).map(p => p.id) : [],
          };
        })()`);

        const channels = pinnedChannels ?? (await getVisibleChannels(cdp, args.channels));
        if (channels.length < 2) throw new Error(`Only found ${channels.length} visible sidebar channels`);
        pinnedChannels = channels;
        report.channelsUsed = channels.length;

        const channelSwitch = await measureChannelSwitches(cdp, channels, args.profile);
        pinnedScrollChannel = await selectBusiestChannel(cdp, channels, pinnedScrollChannel);
        const scroll = await measureScroll(cdp, args.profile);
        const hover = await measureHover(cdp, args.profile);
        const quickSwitcher = await measureQuickSwitcher(cdp, args.profile);
        const resize = await measureResize(cdp, args.profile);
        const idle = await measureIdle(cdp, 3000, args.profile);
        const memory = await captureMemory(cdp);

        runsByMode[mode].push({
          mode,
          runIndex,
          slickActive: stateInfo.slickActive,
          enabledPlugins: stateInfo.enabledPlugins,
          boot,
          channelSwitch,
          scroll,
          hover,
          quickSwitcher,
          resize,
          idle,
          memory,
        });
      }
    }

    for (const mode of modes) {
      if (runsByMode[mode].length) report.results[mode] = aggregateRuns(mode, runsByMode[mode]);
    }

    // Restore Slick mode cleanly if stock ran last.
    if (modes.at(-1) === 'stock') {
      await cdp.eval(`sessionStorage.removeItem('slick:preload-recovery')`).catch(() => {});
    }
  } finally {
    cdp.close();
  }

  if (report.results.stock && report.results.slick) {
    printComparisonTable('Stock Slack', report.results.stock.summary, 'Slick', report.results.slick.summary);
  } else if (report.results.slick) {
    printSingleTable('Slick', report.results.slick.summary);
  } else if (report.results.stock) {
    printSingleTable('Stock Slack', report.results.stock.summary);
  }

  for (const mode of modes) {
    const agg = report.results[mode];
    if (agg) printHotspots(mode, agg.topHotspots);
  }

  if (args.compare) {
    const base = JSON.parse(await readFile(args.compare, 'utf8')) as BenchReport;
    const baseSummary = base.results.slick?.summary ?? base.results.stock?.summary;
    const curSummary = report.results.slick?.summary ?? report.results.stock?.summary;
    if (baseSummary && curSummary) {
      printComparisonTable('Baseline', baseSummary, 'Candidate', curSummary);
    }
  }

  if (args.out) {
    await mkdir(path.dirname(args.out), { recursive: true });
    await writeFile(args.out, JSON.stringify(report, null, 2));
    console.error(`\n[bench] wrote ${args.out}`);
  }
}

await main();
