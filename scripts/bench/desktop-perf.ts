// node scripts/bench/desktop-perf.ts [--stock] [--channels C1,C2] [--out file.json]
// Measures the desktop app already running with CDP on :9229, once. desktop-perf-run.ts drives interleaved comparisons.
// Reads only ids, counts and timings. Opens only channels without unread state; types only into a focused Quick Switcher.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const SEL = {
  sidebarItem: '[data-qa-channel-sidebar-channel-id]',
  sidebarScroller: '.p-channel_sidebar__list .c-scrollbar__hider',
  unread:
    '.p-channel_sidebar__channel--unread, .p-channel_sidebar__channel--has-badge, .p-channel_sidebar__badge, .c-mention_badge',
  muted: '.p-channel_sidebar__channel--muted',
  messageList: '.c-virtual_list.c-message_list',
  message: '[data-qa="message_container"][data-msg-channel-id]',
  switcherInput: '[data-qa="focusable_search_input"] .ql-editor',
  switcherResults: '[role="listbox"]',
  composer: '[data-qa="message_input"] .ql-editor',
  userButton: '[data-qa="user-button"]',
  menu: '[role="menu"]',
  dialog: '[role="dialog"]',
};

export type Json = any;

export class Cdp {
  #ws: WebSocket;
  #id = 0;
  #pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  #listeners = new Map<string, Set<(p: Json) => void>>();

  constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.#pending.get(msg.id);
        this.#pending.delete(msg.id);
        if (msg.error) entry?.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else entry?.resolve(msg.result);
      } else for (const fn of this.#listeners.get(msg.method) ?? []) fn(msg.params);
    });
    ws.addEventListener('close', () => {
      for (const { reject } of this.#pending.values()) reject(new Error('CDP socket closed'));
      this.#pending.clear();
    });
  }

  static async connect(url: string) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error(`cannot connect to ${url}`)), { once: true });
    });
    return new Cdp(ws);
  }

  send<T = Json>(method: string, params: object = {}): Promise<T> {
    const id = ++this.#id;
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, fn: (p: Json) => void) {
    const set = this.#listeners.get(method) ?? new Set();
    this.#listeners.set(method, set.add(fn));
    return () => set.delete(fn);
  }

  async eval<T = Json>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    return res.result.value as T;
  }

  close() {
    this.#ws.close();
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const round = (n: number) => Math.round(n * 100) / 100;
export const loadavg = () => readFileSync('/proc/loadavg', 'utf8').split(' ').slice(0, 3).map(Number);
const js = JSON.stringify;

export function quantile(values: number[], q: number) {
  const s = values.filter(Number.isFinite).toSorted((a, b) => a - b);
  if (!s.length) return NaN;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
}

export async function pageTarget(cdpUrl: string) {
  const targets: Json[] = await (await fetch(`${cdpUrl}/json/list`)).json();
  return targets.find((t) => t.type === 'page' && t.url.startsWith('https://app.slack.com/client')) ?? null;
}

export interface Scenario {
  attempted: number;
  samples: Record<string, number[]>;
  failures: { reason: string; at?: string }[];
  load: number[][];
  records?: Record<string, unknown>[];
}

function scenario(): Scenario {
  return { attempted: 0, samples: {}, failures: [], load: [loadavg()] };
}

function push(s: Scenario, values: Record<string, number>) {
  for (const [k, v] of Object.entries(values)) (s.samples[k] ??= []).push(round(v));
}

// Same source for new documents (boot) and the live one; owns in-page timestamps so CDP round trips stay out of results.
export const HELPER = `(() => {
  if (window.__bench) return true;
  const S = ${js(SEL)};
  const raf = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  const raf2 = () => raf().then(raf);
  let input = 0;
  for (const type of ['pointerdown', 'keydown', 'beforeinput']) addEventListener(type, (e) => { input = e.timeStamp; }, true);
  const longTasks = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(e.duration); })
      .observe({ type: 'longtask', buffered: true });
  } catch {}
  let styleAt = 0;
  let styleMutations = 0;
  const watchHead = () => {
    if (!document.head) return void setTimeout(watchHead, 20);
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        if (el?.matches?.('style[data-slick-style]') || [...r.addedNodes].some((n) => n.matches?.('style[data-slick-style]'))) {
          styleAt = performance.now();
          styleMutations++;
          return;
        }
      }
    }).observe(document.head, { childList: true, subtree: true, characterData: true });
  };
  watchHead();
  const visible = (el) => { if (!el?.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const listItems = () => [...(document.querySelector(S.messageList)?.querySelectorAll('.c-virtual_list__item') ?? [])];
  const workspaceReady = () => document.querySelectorAll(S.sidebarItem).length >= 3 && listItems().length > 0;
  let readyAt = 0;
  let readyOnInstall = false;
  const firstCheck = workspaceReady();
  const watchReady = () => {
    if (workspaceReady()) raf2().then(() => { readyAt = performance.now(); readyOnInstall = firstCheck; performance.mark('bench:ready'); });
    else setTimeout(watchReady, 16);
  };
  watchReady();
  const until = (cond, timeout) => new Promise((resolve) => {
    const end = performance.now() + timeout;
    const tick = () => {
      let v;
      try { v = cond(); } catch {}
      if (v) return void raf2().then((at) => resolve({ ok: true, at, value: v }));
      if (performance.now() > end) return void resolve({ ok: false, at: performance.now() });
      requestAnimationFrame(tick);
    };
    tick();
  });
  let frames = null;
  const switcherInput = () => { const el = document.querySelector(S.switcherInput); return visible(el) ? el : null; };
  const results = () => switcherInput()?.closest('[role="dialog"], .ReactModal__Content')?.querySelector(S.switcherResults) ?? document.querySelector(S.switcherResults);
  const resultsSignature = () => { const l = results(); return l ? l.querySelectorAll('[role="option"]').length + ':' + l.textContent.length : null; };
  const opacity = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  const finiteAnimations = (root) => document.getAnimations().filter((a) => {
    if (a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity) return false;
    const t = a.effect?.target;
    return !t || root.contains(t) || t.contains(root);
  });
  let overlay = null;
  const overlayFinders = {
    switcher: () => switcherInput(),
    menu: (before) => [...document.querySelectorAll(S.menu)].find((m) => !before.has(m) && visible(m)),
    dialog: (before) => [...document.querySelectorAll(S.dialog)].find((m) => !before.has(m) && visible(m) && !m.querySelector(S.switcherInput) && !m.querySelector(S.menu)),
  };
  const kindSelector = { switcher: S.switcherInput, menu: S.menu, dialog: S.dialog };
  window.__bench = {
    raf2,
    workspaceReady,
    boot() {
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return { readyAt, readyEpoch: readyAt ? performance.timeOrigin + readyAt : 0, readyOnInstall, dcl: nav?.domContentLoadedEventEnd ?? NaN, fcp: fcp?.startTime ?? NaN, longTasks: longTasks.filter((d) => d >= 0) };
    },
    settleState() { return { now: performance.now(), readyAt, styleAt, styleMutations, longTasks: longTasks.length }; },
    windowState() { return { visibility: document.visibilityState, focus: document.hasFocus(), w: innerWidth, h: innerHeight, dpr: devicePixelRatio }; },
    slick() { return typeof window.__slickPluginManager !== 'undefined'; },
    takeLongTasks() { return longTasks.splice(0); },
    mark(name) { performance.mark(name); },
    clearInput() { input = 0; },
    startFrames() {
      frames = [];
      let last = performance.now();
      const tick = (now) => { if (!frames) return; frames.push(now - last); last = now; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    },
    stopFrames() { const f = (frames ?? []).slice(1); frames = null; return f; },
    sidebar() {
      const seen = new Set();
      const out = [];
      for (const el of document.querySelectorAll(S.sidebarItem)) {
        const id = el.getAttribute('data-qa-channel-sidebar-channel-id');
        if (seen.has(id)) continue;
        seen.add(id);
        const r = el.getBoundingClientRect();
        const row = el.closest('.p-channel_sidebar__channel, [role="treeitem"]') ?? el;
        const flagged = (sel) => !!(el.matches(sel) || el.querySelector(sel) || el.closest(sel) || row.matches(sel) || row.querySelector(sel));
        out.push({
          id,
          type: el.getAttribute('data-qa-channel-sidebar-channel-type'),
          unread: flagged(S.unread),
          muted: flagged(S.muted),
          x: Math.round(r.left + Math.min(r.width / 2, 80)),
          y: Math.round(r.top + r.height / 2),
          visible: r.height > 10 && r.top > 60 && r.bottom < innerHeight - 10,
        });
      }
      return out;
    },
    scrollSidebar(top) {
      const sc = document.querySelector(S.sidebarScroller);
      if (!sc) return null;
      sc.scrollTop = top;
      return { top: sc.scrollTop, max: sc.scrollHeight - sc.clientHeight, page: sc.clientHeight };
    },
    currentChannel() { return location.pathname.split('/')[3] ?? null; },
    armSwitch() { input = 0; },
    async awaitSwitch(id, timeout) {
      const r = await until(() => {
        if (!location.pathname.includes('/' + id)) return false;
        const msgs = [...(document.querySelector(S.messageList)?.querySelectorAll(S.message) ?? [])];
        return msgs.length > 0 && msgs.every((m) => m.getAttribute('data-msg-channel-id') === id);
      }, timeout);
      if (!input) return { ok: false, reason: 'no pointerdown reached the page' };
      if (!r.ok) {
        const msgs = [...(document.querySelector(S.messageList)?.querySelectorAll(S.message) ?? [])];
        const reason = !location.pathname.includes('/' + id) ? 'route did not change'
          : !msgs.length ? 'no message rows rendered' : 'rows of another channel still rendered';
        return { ok: false, reason };
      }
      return { ok: true, ms: r.at - input };
    },
    switcherState() {
      const el = switcherInput();
      return { open: !!el, focused: !!el && document.activeElement === el && !el.closest('[data-qa="message_input"]'), value: el ? el.textContent : null, composerFocused: !!document.activeElement?.closest(S.composer) };
    },
    armOverlay(kind) { overlay = { kind, before: new Set(document.querySelectorAll(kindSelector[kind])), el: null, root: null }; input = 0; },
    async awaitOverlay(open, timeout) {
      const o = overlay;
      if (!o) return { ok: false, reason: 'overlay not armed' };
      const find = () => overlayFinders[o.kind](o.before);
      const present = open
        ? await until(() => { const el = find(); if (el && (o.kind !== 'switcher' || document.activeElement === el)) return el; }, timeout)
        : await until(() => !visible(o.el), timeout);
      if (!input) return { ok: false, reason: 'input did not reach the page' };
      if (!present.ok) return { ok: false, reason: open ? o.kind + ' did not open' + (o.kind === 'switcher' && find() ? ' with focus' : '') : o.kind + ' did not close' };
      if (open) {
        o.el = present.value;
        o.root = o.el.closest('.ReactModal__Overlay') ?? o.el.closest(S.dialog) ?? o.el;
      }
      let sig = null;
      const settled = await until(() => {
        const live = o.root.isConnected && visible(o.root);
        const next = live ? opacity(o.el) + '|' + getComputedStyle(o.root).transform + '|' + getComputedStyle(o.el).transform : 'gone';
        const still = next === sig;
        sig = next;
        return still && (!live || finiteAnimations(o.root).length === 0) && (!open || opacity(o.el) > 0.99);
      }, timeout);
      if (!settled.ok) return { ok: false, reason: o.kind + (open ? ' open' : ' close') + ' never settled' };
      return { ok: true, ms: present.at - input, settledMs: settled.at - input };
    },
    async awaitResults(before, query, timeout) {
      const changed = () => {
        const list = results();
        if (!list || switcherInput()?.textContent !== query) return false;
        return resultsSignature() !== before && list.querySelector('[role="option"]');
      };
      const first = await until(changed, timeout);
      if (!input) return { ok: false, reason: 'typing did not reach the input' };
      if (!first.ok) return { ok: false, reason: switcherInput()?.textContent !== query ? 'query not in input' : 'results did not update' };
      let sig = resultsSignature();
      let stableAt = first.at;
      const end = performance.now() + timeout;
      while (performance.now() < end) {
        await new Promise((r) => setTimeout(r, 50));
        const next = resultsSignature();
        if (next !== sig) { sig = next; stableAt = await raf2(); }
        else if (performance.now() - stableAt >= 300) break;
      }
      return { ok: true, firstMs: first.at - input, settledMs: stableAt - input };
    },
    resultsSignature,
    listCenter() {
      const el = document.querySelector(S.messageList);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), items: listItems().length };
    },
    rowPoints() {
      const list = document.querySelector(S.messageList);
      if (!list) return [];
      const lr = list.getBoundingClientRect();
      return listItems().map((el) => el.getBoundingClientRect())
        .filter((r) => r.height >= 20 && r.top > lr.top + 8 && r.bottom < lr.bottom - 8)
        .map((r) => ({ x: Math.round(r.left + Math.min(260, r.width * 0.4)), y: Math.round(r.top + r.height / 2) }));
    },
    center(el) { if (!visible(el)) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; },
    userButton() { return this.center(document.querySelector(S.userButton)); },
    menuItem(text) { return this.center([...document.querySelectorAll(S.menu + ' [role="menuitem"], ' + S.menu + ' button')].find((el) => el.textContent.trim() === text)); },
    anyOpen(kind) { return [...document.querySelectorAll(kindSelector[kind])].some((el) => visible(el) && (kind !== 'dialog' || (!el.querySelector(S.switcherInput) && !el.querySelector(S.menu)))); },
    composerText() { const el = document.querySelector(S.composer); return el ? el.textContent : null; },
    cssStats() {
      let rules = 0;
      for (const sheet of document.styleSheets) try { rules += sheet.cssRules.length; } catch {}
      return { sheets: document.styleSheets.length, rules, slickStyles: document.querySelectorAll('style[data-slick-style]').length };
    },
  };
  return true;
})()`;

// Cumulative CPU (ms) and PSS (MB) of every process of the app, read from /proc (works inside the desktop's PID namespace).
export function appProcesses(match: string) {
  const out: { pid: number; type: string; cpuMs: number; pssMB: number }[] = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const cmd = readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0');
      if (!cmd[0]?.includes(match)) continue;
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const cpuMs = (Number(fields[11]) + Number(fields[12])) * 10;
      let pssMB = NaN;
      try {
        pssMB = Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${name}/smaps_rollup`, 'utf8'))?.[1]) / 1024;
      } catch {}
      const type = /--type=([\w-]+)/.exec(cmd.join(' '))?.[1] ?? 'main';
      out.push({ pid: Number(name), type, cpuMs, pssMB });
    } catch {}
  }
  return out;
}

type Snapshot = { m: Record<string, number>; cpu: Record<string, number>; t: number };

function cpuByType(procMatch: string) {
  const cpu: Record<string, number> = { all: 0 };
  for (const p of appProcesses(procMatch)) {
    cpu.all += p.cpuMs;
    cpu[p.type] = (cpu[p.type] ?? 0) + p.cpuMs;
  }
  return cpu;
}

async function snapshot(cdp: Cdp, procMatch: string): Promise<Snapshot> {
  const { metrics } = await cdp.send<{ metrics: { name: string; value: number }[] }>('Performance.getMetrics');
  return {
    m: Object.fromEntries(metrics.map((x) => [x.name, x.value])),
    cpu: cpuByType(procMatch),
    t: performance.now(),
  };
}

function delta(a: Snapshot, b: Snapshot) {
  const d = (k: string) => (b.m[k] ?? 0) - (a.m[k] ?? 0);
  const c = (k: string) => (b.cpu[k] ?? 0) - (a.cpu[k] ?? 0);
  return {
    scriptMs: d('ScriptDuration') * 1000,
    taskMs: d('TaskDuration') * 1000,
    recalcMs: d('RecalcStyleDuration') * 1000,
    recalcs: d('RecalcStyleCount'),
    layoutMs: d('LayoutDuration') * 1000,
    layouts: d('LayoutCount'),
    appCpuMs: c('all'),
    rendererCpuMs: c('renderer'),
    mainProcCpuMs: c('main'),
    gpuCpuMs: c('gpu-process'),
  };
}

const VSYNC = 1000 / 60;

function frameStats(frames: number[]) {
  return {
    frames: frames.length,
    frameP50: quantile(frames, 0.5),
    frameP95: quantile(frames, 0.95),
    frameMax: frames.length ? Math.max(...frames) : NaN,
    droppedFrames: frames.reduce((n, f) => n + Math.max(0, Math.round(f / VSYNC) - 1), 0),
  };
}

async function key(cdp: Cdp, k: string, code: string, vk: number, modifiers = 0) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
}
const escape = (cdp: Cdp) => key(cdp, 'Escape', 'Escape', 27);

async function click(cdp: Cdp, x: number, y: number, arm: string) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await sleep(60);
  await cdp.eval(arm);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function waitFor<T>(fn: () => Promise<T>, timeout: number, what: string): Promise<T> {
  const end = Date.now() + timeout;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${last}` : ''}`);
}

export async function trace<T>(cdp: Cdp, categories: string[], fn: () => Promise<T>) {
  const events: Json[] = [];
  const offData = cdp.on('Tracing.dataCollected', (p) => events.push(...p.value));
  let finish = () => {};
  const complete = new Promise<void>((r) => (finish = r));
  const offDone = cdp.on('Tracing.tracingComplete', () => finish());
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: categories },
  });
  try {
    return { result: await fn(), events };
  } finally {
    await cdp.send('Tracing.end');
    await Promise.race([complete, sleep(15_000)]);
    offData();
    offDone();
  }
}

const isMark = (e: Json, name: string) => e.name === name && String(e.cat).includes('blink.user_timing');
const isTask = (e: Json) => e.ph === 'X' && String(e.cat).includes('toplevel') && e.name.endsWith('RunTask');

function topLevel(events: Json[]) {
  const byThread = new Map<string, Json[]>();
  for (const e of events.filter(isTask)) {
    const k = `${e.pid}:${e.tid}`;
    byThread.set(k, [...(byThread.get(k) ?? []), e]);
  }
  const out: Json[] = [];
  for (const list of byThread.values()) {
    let end = -Infinity;
    for (const e of list.toSorted((a, b) => a.ts - b.ts)) {
      if (e.ts < end) continue;
      out.push(e);
      end = e.ts + (e.dur ?? 0);
    }
  }
  return out;
}

export function bootTrace(events: Json[], readyAtMs: number) {
  const ready = events.filter((e) => isMark(e, 'bench:ready')).at(-1);
  if (!ready) return null;
  const to = ready.ts;
  const from = to - readyAtMs * 1000;
  const overlap = (e: Json) => Math.max(0, Math.min(e.ts + e.dur, to) - Math.max(e.ts, from)) / 1000;
  const tasks = topLevel(events);
  const main = tasks.filter((e) => e.pid === ready.pid && e.tid === ready.tid);
  const sum = (list: Json[]) => list.reduce((n, e) => n + overlap(e), 0);
  const long = main.filter((e) => e.dur > 50_000 && e.ts >= from && e.ts < to);
  return {
    mainThreadMs: sum(main),
    rendererMs: sum(tasks.filter((e) => e.pid === ready.pid)),
    otherProcessesMs: sum(tasks.filter((e) => e.pid !== ready.pid)),
    longTasks: long.length,
    tbtMs: long.reduce((n, e) => n + e.dur / 1000 - 50, 0),
  };
}

// Splits main-thread restyle/layout work at the bench:p:<phase> marks; each phase runs from the previous mark.
function restylePhases(events: Json[]) {
  const marks = events
    .filter((e) => e.name.startsWith('bench:p:') && String(e.cat).includes('blink.user_timing'))
    .toSorted((a, b) => a.ts - b.ts);
  if (marks.length < 2) return null;
  const { pid, tid } = marks[0];
  const out: Record<string, number> = {};
  for (let i = 1; i < marks.length; i++) {
    const phase = marks[i].name.slice(8);
    const inPhase = events.filter(
      (e) => e.pid === pid && e.tid === tid && e.ts >= marks[i - 1].ts && e.ts < marks[i].ts,
    );
    const restyles = inPhase.filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X');
    out[`${phase}Elements`] = restyles.reduce(
      (n, e) => n + (e.args?.elementCount ?? e.args?.data?.elementCount ?? 0),
      0,
    );
    out[`${phase}Restyles`] = restyles.length;
    out[`${phase}Layouts`] = inPhase.filter((e) => e.name === 'Layout' && e.ph === 'X').length;
  }
  return out;
}

export interface Options {
  stock: boolean;
  slick: boolean;
  channels: string[];
  count: number;
  boots: number;
  passes: number;
  qs: number;
  overlays: number;
  runs: number;
  idle: number;
  query: string;
  settleMin: number;
  settleMax: number;
  trace: boolean;
  procMatch: string;
}

export const DEFAULTS: Options = {
  stock: false,
  slick: true,
  channels: [],
  count: 6,
  boots: 2,
  passes: 3,
  qs: 5,
  overlays: 3,
  runs: 2,
  idle: 10,
  query: 'gen',
  settleMin: 15,
  settleMax: 45,
  trace: true,
  procMatch: 'node_modules/electron/dist/electron',
};

type SidebarItem = {
  id: string;
  type: string;
  unread: boolean;
  muted: boolean;
  x: number;
  y: number;
  visible: boolean;
};
type Step = { ok: true; ms: number; settledMs?: number } | { ok: false; reason: string };

export class Bench {
  cdp: Cdp;
  o: Options;
  problems: string[] = [];
  composer: (string | null)[] = [];

  constructor(cdp: Cdp, o: Options) {
    this.cdp = cdp;
    this.o = o;
  }

  helper() {
    return this.cdp.eval(HELPER);
  }

  async windowOk(s?: Scenario) {
    await this.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const w = await this.cdp.eval('__bench.windowState()');
    const ok = w.visibility === 'visible' && w.focus;
    if (!ok) {
      const reason = `window not visible/focused (${w.visibility}, focus=${w.focus})`;
      if (s) s.failures.push({ reason });
      else throw new Error(reason);
    }
    return ok;
  }

  async checkSlick(when: string) {
    const present = await this.cdp.eval<boolean>('__bench.slick()');
    if (present !== this.o.slick)
      this.problems.push(`${when}: Slick ${present ? 'present but not expected' : 'missing'}`);
    return present;
  }

  async reload(): Promise<{ readyAt: number; [k: string]: Json }> {
    if (this.o.stock) await this.cdp.eval(`sessionStorage.setItem('slick:preload-recovery', '1')`);
    await this.cdp.send('Page.reload', { ignoreCache: false });
    await sleep(300);
    const boot = await waitFor(
      async () => {
        const b = await this.cdp.eval(`window.__bench?.boot()`);
        return b?.readyAt ? b : null;
      },
      90_000,
      'workspace after reload',
    );
    await this.helper();
    await this.windowOk();
    await this.checkSlick('reload');
    return boot;
  }

  async boot() {
    const s = scenario();
    const traced = scenario();
    await this.reload();
    await sleep(2000);
    if (this.o.trace) {
      traced.attempted++;
      const { result, events } = await trace(this.cdp, ['toplevel', 'blink.user_timing', '__metadata'], () =>
        this.reload(),
      );
      const t = bootTrace(events, result.readyAt);
      if (t) push(traced, { readyMs: result.readyAt, ...t });
      else traced.failures.push({ reason: 'bench:ready mark missing from trace' });
      traced.load.push(loadavg());
      await sleep(2000);
    }
    for (let i = 0; i < this.o.boots; i++) {
      s.attempted++;
      const before = await snapshot(this.cdp, this.o.procMatch);
      const b = await this.reload();
      const after = await snapshot(this.cdp, this.o.procMatch);
      const { appCpuMs, mainProcCpuMs } = delta(before, after);
      push(s, {
        readyMs: b.readyAt,
        dclMs: b.dcl,
        fcpMs: b.fcp,
        longTasks: b.longTasks.length,
        tbtMs: b.longTasks.reduce((n: number, d: number) => n + Math.max(0, d - 50), 0),
        appCpuMs,
        mainProcCpuMs,
        heapMB: after.m.JSHeapUsedSize / 2 ** 20,
        nodes: after.m.Nodes,
      });
      if (i < this.o.boots - 1) await sleep(2000);
    }
    s.load.push(loadavg());
    return { boot: s, bootTrace: traced };
  }

  async findChannel(id: string): Promise<SidebarItem | null> {
    const look = async () =>
      (await this.cdp.eval<SidebarItem[]>('__bench.sidebar()')).find((c) => c.id === id && c.visible) ?? null;
    let hit = await look();
    if (hit) return hit;
    const first = await this.cdp.eval('__bench.scrollSidebar(0)');
    if (!first) return null;
    for (let top = 0; top <= first.max + first.page; top += Math.max(100, first.page * 0.6)) {
      await this.cdp.eval(`(__bench.scrollSidebar(${top}), __bench.raf2())`);
      if ((hit = await look())) return hit;
    }
    return null;
  }

  async resolveChannels() {
    const dropped: string[] = [];
    const missing: string[] = [];
    if (!this.o.channels.length) {
      const found = new Set<string>();
      const first = await this.cdp.eval('__bench.scrollSidebar(0)');
      for (
        let top = 0;
        found.size < this.o.count && top <= (first?.max ?? 0) + (first?.page ?? 0);
        top += Math.max(100, (first?.page ?? 0) * 0.6)
      ) {
        await this.cdp.eval(`(__bench.scrollSidebar(${top}), __bench.raf2())`);
        for (const c of await this.cdp.eval<SidebarItem[]>('__bench.sidebar()')) {
          if (c.visible && (c.type === 'channel' || c.type === 'private') && !c.unread && !c.muted) found.add(c.id);
        }
      }
      await this.cdp.eval('__bench.scrollSidebar(0)');
      return { used: [...found].slice(0, this.o.count), dropped, missing };
    }
    const used: string[] = [];
    for (const id of this.o.channels) {
      const hit = await this.findChannel(id);
      if (!hit) missing.push(id);
      else if (hit.unread || hit.muted) dropped.push(id);
      else used.push(id);
    }
    await this.cdp.eval('__bench.scrollSidebar(0)');
    return { used, dropped, missing };
  }

  // null: the channel gained unread state and must not be opened.
  async openChannel(id: string, timeout = 8000): Promise<Step | null> {
    const hit = await this.findChannel(id);
    if (!hit) return { ok: false, reason: 'not found in sidebar' };
    if (hit.unread || hit.muted) return null;
    await this.cdp.eval('__bench.raf2()');
    await click(this.cdp, hit.x, hit.y, '__bench.armSwitch()');
    const r = await this.cdp.eval<Step>(`__bench.awaitSwitch(${js(id)}, ${timeout})`);
    this.composer.push(await this.cdp.eval('__bench.composerText()'));
    return r;
  }

  async channelSwitch(channels: string[], dropped: Set<string>, afterWarmup: () => Promise<void>) {
    const s = scenario();
    const records: Record<string, unknown>[] = [];
    const visit = async (id: string, measure: boolean) => {
      if (dropped.has(id)) return;
      const current = await this.cdp.eval<string | null>('__bench.currentChannel()');
      if (current === id) return;
      if (measure && !(await this.windowOk(s))) return;
      const before = await snapshot(this.cdp, this.o.procMatch);
      const r = await this.openChannel(id);
      const after = await snapshot(this.cdp, this.o.procMatch);
      if (r === null) dropped.add(id);
      else if (!r.ok) {
        if (measure) s.attempted++;
        s.failures.push({ reason: `${measure ? '' : 'warm-up: '}${r.reason}`, at: id });
        if (!measure) dropped.add(id);
      } else if (measure) {
        s.attempted++;
        const values = { ms: r.ms, ...delta(before, after) };
        records.push({ channel: id, from: current, ...values });
        push(s, values);
      }
      await sleep(250);
    };
    for (const id of channels) await visit(id, false);
    await afterWarmup();
    for (let p = 0; p < this.o.passes; p++) for (const id of channels) await visit(id, true);
    s.records = records;
    s.load.push(loadavg());
    return s;
  }

  // One Quick Switcher cycle. Never types unless the switcher input is document.activeElement.
  async switcherCycle(
    marks = false,
  ): Promise<{ ok: true; values: Record<string, number> } | { ok: false; reason: string }> {
    const fail = async (reason: string) => {
      if ((await this.cdp.eval('__bench.switcherState()')).open) await escape(this.cdp);
      await sleep(500);
      return { ok: false as const, reason };
    };
    if ((await this.cdp.eval('__bench.switcherState()')).open) return fail('switcher already open before cycle');
    if (marks) await this.cdp.eval(`__bench.mark('bench:p:start')`);
    await this.cdp.eval(`__bench.armOverlay('switcher')`);
    await key(this.cdp, 'k', 'KeyK', 75, 2);
    const open = await this.cdp.eval<Step>('__bench.awaitOverlay(true, 3000)');
    if (!open.ok) return fail(open.reason);
    if (marks) await this.cdp.eval(`__bench.mark('bench:p:open')`);
    const state = await this.cdp.eval('__bench.switcherState()');
    if (!state.focused || state.composerFocused || state.value)
      return fail('switcher input not verified focused and empty; nothing typed');
    const sig = await this.cdp.eval<string | null>('__bench.resultsSignature()');
    await this.cdp.eval('__bench.clearInput()');
    await this.cdp.send('Input.insertText', { text: this.o.query });
    const res = await this.cdp.eval(`__bench.awaitResults(${js(sig)}, ${js(this.o.query)}, 4000)`);
    if (!res.ok) return fail(res.reason);
    if (marks) await this.cdp.eval(`__bench.mark('bench:p:type')`);
    await this.cdp.eval('__bench.clearInput()');
    await escape(this.cdp);
    const close = await this.cdp.eval<Step>('__bench.awaitOverlay(false, 3000)');
    if (!close.ok) return fail(close.reason);
    if (marks) await this.cdp.eval(`__bench.mark('bench:p:close')`);
    return {
      ok: true,
      values: {
        openMs: open.ms,
        openSettledMs: open.settledMs!,
        resultsMs: res.firstMs,
        resultsSettledMs: res.settledMs,
        closeMs: close.ms,
        closeSettledMs: close.settledMs!,
      },
    };
  }

  // menu: user menu by click. dialog: Preferences, clicked in that menu (exact label match, else nothing is clicked).
  async overlayCycle(
    kind: 'menu' | 'dialog',
    marks = false,
  ): Promise<{ ok: true; values: Record<string, number> } | { ok: false; reason: string }> {
    const fail = async (reason: string) => {
      for (
        let i = 0;
        i < 2 &&
        ((await this.cdp.eval('__bench.anyOpen("dialog")')) || (await this.cdp.eval('__bench.anyOpen("menu")')));
        i++
      ) {
        await escape(this.cdp);
        await sleep(400);
      }
      await sleep(300);
      return { ok: false as const, reason };
    };
    if ((await this.cdp.eval(`__bench.anyOpen('menu')`)) || (await this.cdp.eval(`__bench.anyOpen('dialog')`))) {
      return fail(`menu or dialog already open before ${kind} cycle`);
    }
    const p = await this.cdp.eval('__bench.userButton()');
    if (!p) return fail('user button not found');
    if (marks && kind === 'menu') await this.cdp.eval(`__bench.mark('bench:p:start')`);
    await click(this.cdp, p.x, p.y, `__bench.armOverlay('menu')`);
    const menu = await this.cdp.eval<Step>('__bench.awaitOverlay(true, 4000)');
    if (!menu.ok) return fail(menu.reason);
    let open: Step = menu;
    if (kind === 'dialog') {
      const item = await this.cdp.eval(`__bench.menuItem('Preferences')`);
      if (!item) return fail('Preferences menu item not found; nothing clicked');
      if (marks) await this.cdp.eval(`__bench.mark('bench:p:start')`);
      await click(this.cdp, item.x, item.y, `__bench.armOverlay('dialog')`);
      open = await this.cdp.eval<Step>('__bench.awaitOverlay(true, 5000)');
    }
    if (!open.ok) return fail(open.reason);
    if (marks) await this.cdp.eval(`__bench.mark('bench:p:open')`);
    await this.cdp.eval('__bench.clearInput()');
    await escape(this.cdp);
    const close = await this.cdp.eval<Step>('__bench.awaitOverlay(false, 3000)');
    if (!close.ok) return fail(close.reason);
    if (marks) await this.cdp.eval(`__bench.mark('bench:p:close')`);
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    return {
      ok: true,
      values: { openMs: open.ms, openSettledMs: open.settledMs!, closeMs: close.ms, closeSettledMs: close.settledMs! },
    };
  }

  async cycles(cycle: () => ReturnType<Bench['switcherCycle']>, n: number) {
    const s = scenario();
    for (let i = 0; i <= n; i++) {
      const measure = i > 0;
      if (measure && !(await this.windowOk(s))) continue;
      const before = await snapshot(this.cdp, this.o.procMatch);
      const r = await cycle();
      const after = await snapshot(this.cdp, this.o.procMatch);
      if (measure) s.attempted++;
      if (!r.ok) s.failures.push({ reason: `${measure ? '' : 'warm-up: '}${r.reason}` });
      else if (measure) push(s, { ...r.values, ...delta(before, after) });
      await sleep(400);
    }
    s.load.push(loadavg());
    return s;
  }

  async instrumented() {
    const s = scenario();
    const run = async (name: string, cycle: () => ReturnType<Bench['switcherCycle']>) => {
      s.attempted++;
      const { result, events } = await trace(
        this.cdp,
        ['devtools.timeline', 'blink.user_timing', 'toplevel', '__metadata'],
        cycle,
      );
      const phases = restylePhases(events);
      if (!result.ok || !phases)
        s.failures.push({ reason: result.ok ? 'phase marks missing' : result.reason, at: name });
      else push(s, Object.fromEntries(Object.entries(phases).map(([k, v]) => [`${name}.${k}`, v])));
      await sleep(400);
    };
    await run('switcher', () => this.switcherCycle(true));
    await run('menu', () => this.overlayCycle('menu', true));
    await run('dialog', () => this.overlayCycle('dialog', true));
    s.load.push(loadavg());
    return s;
  }

  async framed(s: Scenario, fn: () => Promise<void>) {
    const before = await snapshot(this.cdp, this.o.procMatch);
    await this.cdp.eval('(__bench.takeLongTasks(), __bench.startFrames())');
    await fn();
    await this.cdp.eval('__bench.raf2()');
    const frames = await this.cdp.eval<number[]>('__bench.stopFrames()');
    const longTasks = await this.cdp.eval<number[]>('__bench.takeLongTasks()');
    const after = await snapshot(this.cdp, this.o.procMatch);
    return { ...frameStats(frames), longTasks: longTasks.length, ...delta(before, after) };
  }

  async scroll() {
    const s = scenario();
    for (let i = 0; i <= this.o.runs; i++) {
      const measure = i > 0;
      if (measure && !(await this.windowOk(s))) continue;
      if (measure) s.attempted++;
      const c = await this.cdp.eval('__bench.listCenter()');
      if (!c?.items) {
        s.failures.push({ reason: `${measure ? '' : 'warm-up: '}no message list` });
        continue;
      }
      await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
      await sleep(200);
      const values = await this.framed(s, async () => {
        for (let t = 0; t < 48; t++) {
          const deltaY = t < 24 ? -240 : 240;
          await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY });
          await sleep(25);
        }
        await sleep(300);
      });
      if (values.frames < 20) s.failures.push({ reason: `only ${values.frames} frames recorded` });
      else if (measure) push(s, values);
      await sleep(500);
    }
    s.load.push(loadavg());
    return s;
  }

  async hover() {
    const s = scenario();
    for (let i = 0; i <= this.o.runs; i++) {
      const measure = i > 0;
      if (measure && !(await this.windowOk(s))) continue;
      if (measure) s.attempted++;
      const points = await this.cdp.eval<{ x: number; y: number }[]>('__bench.rowPoints()');
      if (points.length < 3) {
        s.failures.push({ reason: `only ${points.length} message rows visible` });
        continue;
      }
      const sweep = [...points, ...points.toReversed(), ...points];
      const values = await this.framed(s, async () => {
        for (const p of sweep) {
          await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
          await sleep(35);
        }
      });
      await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
      if (measure) push(s, { ...values, targets: sweep.length });
      await sleep(500);
    }
    s.load.push(loadavg());
    return s;
  }

  async idle() {
    const s = scenario();
    s.attempted = 1;
    if (!(await this.windowOk(s))) return s;
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await sleep(1000);
    await this.cdp.eval('__bench.takeLongTasks()');
    const before = await snapshot(this.cdp, this.o.procMatch);
    await sleep(this.o.idle * 1000);
    const after = await snapshot(this.cdp, this.o.procMatch);
    const d = delta(before, after);
    const secs = (after.t - before.t) / 1000;
    push(s, {
      ...d,
      appCpuPct: d.appCpuMs / secs / 10,
      rendererCpuPct: d.rendererCpuMs / secs / 10,
      mainProcCpuPct: d.mainProcCpuMs / secs / 10,
      pageTaskPct: d.taskMs / secs / 10,
      longTasks: (await this.cdp.eval<number[]>('__bench.takeLongTasks()')).length,
    });
    s.load.push(loadavg());
    return s;
  }

  async memorySample() {
    await this.cdp.send('HeapProfiler.collectGarbage');
    await sleep(300);
    await this.cdp.send('HeapProfiler.collectGarbage');
    const m = (await snapshot(this.cdp, this.o.procMatch)).m;
    const css = await this.cdp.eval('__bench.cssStats()');
    const procs = appProcesses(this.o.procMatch);
    return {
      heapMB: m.JSHeapUsedSize / 2 ** 20,
      nodes: m.Nodes,
      layoutObjects: m.LayoutObjects,
      listeners: m.JSEventListeners,
      documents: m.Documents,
      appPssMB: procs.reduce((n, p) => n + p.pssMB, 0),
      rendererPssMB: procs.filter((p) => p.type === 'renderer').reduce((n, p) => n + p.pssMB, 0),
      cssRules: css.rules,
      slickStyles: css.slickStyles,
    };
  }

  async settle() {
    const s = scenario();
    s.attempted = 1;
    const start = Date.now();
    let quietSince = Date.now();
    let lastTasks = -1;
    let state: Json;
    for (;;) {
      state = await this.cdp.eval('__bench.settleState()');
      if (state.longTasks !== lastTasks) {
        lastTasks = state.longTasks;
        quietSince = Date.now();
      }
      const sinceReady = (state.now - state.readyAt) / 1000;
      const styleQuiet = (state.now - Math.max(state.styleAt, state.readyAt)) / 1000 >= 3;
      if (sinceReady >= this.o.settleMin && styleQuiet && Date.now() - quietSince >= 2000) break;
      if ((Date.now() - start) / 1000 > this.o.settleMax) {
        s.failures.push({ reason: `not quiet after ${this.o.settleMax}s (style mutations or long tasks continued)` });
        break;
      }
      await sleep(250);
    }
    push(s, {
      settledAfterReadyMs: state.now - state.readyAt,
      lastSlickStyleMs: state.styleAt,
      slickStyleMutations: state.styleMutations,
    });
    s.load.push(loadavg());
    return s;
  }

  async run() {
    const { cdp, o } = this;
    const started = new Date().toISOString();
    await cdp.send('Page.enable');
    await cdp.send('Performance.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HELPER });
    await waitFor(async () => (await this.helper()) && cdp.eval('__bench.workspaceReady()'), 90_000, 'workspace');
    await this.windowOk();
    const windowState = await cdp.eval('__bench.windowState()');
    const scenarios: Record<string, Scenario> = {};

    const { boot, bootTrace: bt } = await this.boot();
    scenarios.boot = boot;
    if (o.trace) scenarios.bootTrace = bt;

    // First interaction right after the last timed boot, before the app settles.
    const channels = await this.resolveChannels();
    const dropped = new Set(channels.dropped);
    const first = scenario();
    const current = await cdp.eval<string | null>('__bench.currentChannel()');
    const target = channels.used.find((c) => c !== current);
    first.attempted = 2;
    if (!target) first.failures.push({ reason: 'no read channel to switch to' });
    else {
      const r = await this.openChannel(target);
      if (r === null) dropped.add(target);
      if (!r?.ok) first.failures.push({ reason: r ? r.reason : 'target gained unread state', at: target });
      else push(first, { switchMs: r.ms });
    }
    const q = await this.switcherCycle();
    if (!q.ok) first.failures.push({ reason: q.reason, at: 'switcher' });
    else push(first, Object.fromEntries(Object.entries(q.values).map(([k, v]) => [`switcher.${k}`, v])));
    scenarios.first = first;

    scenarios.settle = await this.settle();
    let memStart = await this.memorySample();

    scenarios.switch = await this.channelSwitch(channels.used, dropped, async () => {
      memStart = await this.memorySample();
    });
    const home = channels.used.find((c) => !dropped.has(c));
    if (home && (await cdp.eval('__bench.currentChannel()')) !== home) await this.openChannel(home);
    await sleep(1000);

    scenarios.switcher = await this.cycles(() => this.switcherCycle(), o.qs);
    scenarios.menu = await this.cycles(() => this.overlayCycle('menu'), o.overlays);
    scenarios.dialog = await this.cycles(() => this.overlayCycle('dialog'), o.overlays);
    if (o.trace) scenarios.restyle = await this.instrumented();
    scenarios.scroll = await this.scroll();
    scenarios.hover = await this.hover();
    scenarios.idle = await this.idle();

    const memory = scenario();
    memory.attempted = 1;
    const memEnd = await this.memorySample();
    push(memory, {
      ...memEnd,
      retainedHeapMB: memEnd.heapMB - memStart.heapMB,
      retainedNodes: memEnd.nodes - memStart.nodes,
      retainedListeners: memEnd.listeners - memStart.listeners,
      retainedPssMB: memEnd.appPssMB - memStart.appPssMB,
    });
    memory.load.push(loadavg());
    scenarios.memory = memory;

    await this.checkSlick('end');
    const composerAtEnd = await cdp.eval<string | null>('__bench.composerText()');
    const nonEmpty = [...this.composer, composerAtEnd].filter((t) => t);
    if (nonEmpty.length)
      this.problems.push(`composer not empty in ${nonEmpty.length} checks (lengths ${nonEmpty.map((t) => t!.length)})`);
    for (const [name, s] of Object.entries(scenarios)) {
      if (!Object.values(s.samples).some((v) => v.length)) this.problems.push(`${name}: no samples`);
      const measured = s.failures.filter((f) => !f.reason.startsWith('warm-up: ')).length;
      if (measured) this.problems.push(`${name}: ${measured}/${s.attempted} failed`);
    }
    return {
      stock: o.stock,
      slick: await cdp.eval<boolean>('__bench.slick()'),
      durationS: round((Date.now() - Date.parse(started)) / 1000),
      started,
      finished: new Date().toISOString(),
      window: windowState,
      channels: { used: channels.used, dropped: [...dropped], missing: channels.missing },
      composerChecks: this.composer.length + 1,
      problems: this.problems,
      scenarios,
    };
  }
}

export type RunResult = Awaited<ReturnType<Bench['run']>>;

if (import.meta.main) {
  const { values: a } = parseArgs({
    options: {
      cdp: { type: 'string', default: 'http://127.0.0.1:9229' },
      stock: { type: 'boolean', default: false },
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
  const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
  const o: Options = {
    ...DEFAULTS,
    stock: a.stock!,
    slick: !a.stock,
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
  const target = await pageTarget(a.cdp!);
  if (!target) throw new Error('no https://app.slack.com/client page target; is the workspace signed in?');
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  try {
    const result = await new Bench(cdp, o).run();
    const json = JSON.stringify(result, null, 2);
    if (a.out) writeFileSync(a.out, json);
    else console.log(json);
    for (const [name, s] of Object.entries(result.scenarios)) {
      const first = Object.entries(s.samples)[0];
      console.error(
        `${name.padEnd(10)} n=${String(first?.[1].length ?? 0).padEnd(3)} fail=${s.failures.length} ` +
          (first ? `${first[0]} median=${round(quantile(first[1], 0.5))}` : ''),
      );
    }
    if (result.problems.length) console.error(`problems: ${result.problems.join('; ')}`);
  } finally {
    cdp.close();
  }
}
