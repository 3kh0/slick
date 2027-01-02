import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { MainCtx } from '../../shared/main.ts';

const run = promisify(execFile);
const RATE = 48000;
const FRAME = RATE / 50;
const BYTES = FRAME * Float32Array.BYTES_PER_ELEMENT;

type Playback = {
  index: number;
  client?: number;
  mute: boolean;
  corked: boolean;
  properties: Record<string, string>;
};

type PipeWireClient = { type: string; info?: { props?: Record<string, string | number> } };

export function playbackApps(inputs: Playback[], slick: Set<number>, clients: PipeWireClient[] = []) {
  const apps = new Map<string, { label: string; streams: number[] }>();
  const owners = new Map<number, number>();
  for (const client of clients) {
    const props = client.info?.props;
    if (client.type === 'PipeWire:Interface:Client' && props)
      owners.set(Number(props['object.serial']), Number(props['pipewire.sec.pid']));
  }
  for (const input of inputs) {
    const p = input.properties;
    const pid = Number(p?.['application.process.id'] ?? owners.get(Number(input.client)));
    if (
      !Number.isSafeInteger(pid) ||
      pid <= 0 ||
      slick.has(pid) ||
      !Number.isSafeInteger(input.index) ||
      input.index < 0 ||
      input.index >= 0xffffffff
    )
      continue;
    const binary = p['application.process.binary']?.trim();
    const name = p['application.name']?.trim() || binary;
    if (
      !name ||
      [name, binary, p['application.id'], p['application.icon_name'], p['node.name']].some(
        (v) => v && /\b(slack|slick)\b/i.test(v),
      )
    )
      continue;
    const id = JSON.stringify([p['application.id'] || binary || p['node.name'] || pid, name]);
    const app = apps.get(id) ?? { label: name, streams: [] };
    apps.set(id, app);
    if (!input.mute && !input.corked) app.streams.push(input.index);
  }
  return apps;
}

export function playbackStreams(apps: ReturnType<typeof playbackApps>, source: string) {
  return source === '' ? [...apps.values()].flatMap((app) => app.streams) : (apps.get(source)?.streams ?? []);
}

async function playback(pids: () => Set<number>) {
  const { stdout } = await run('pactl', ['--format=json', 'list', 'sink-inputs'], {
    timeout: 2500,
    maxBuffer: 4194304,
  });
  const inputs: Playback[] = JSON.parse(stdout);
  // Native PipeWire playback can expose its PID only on the owning client.
  const clients = inputs.some(
    (i) => i.client && !i.properties['application.process.id'] && i.properties['object.serial'],
  )
    ? await run('pw-dump', [], { timeout: 2000, maxBuffer: 8388608 })
        .then((r) => JSON.parse(r.stdout))
        .catch(() => [])
    : [];
  return playbackApps(inputs, pids(), clients);
}

export async function audioApps(pids: () => Set<number>) {
  if (process.platform !== 'linux') return [];
  const [apps] = await Promise.all([playback(pids), run('parec', ['--version'], { timeout: 2500 })]);
  return [...apps].map(([value, { label }]) => ({ value, label })).toSorted((a, b) => a.label.localeCompare(b.label));
}

export function mixPlayback(buffers: Map<number, Buffer>) {
  const mixed = new Float32Array(FRAME);
  for (const [id, data] of buffers) {
    if (data.length < BYTES) continue;
    for (let i = 0; i < FRAME; i++) mixed[i] += data.readFloatLE(i * 4);
    buffers.set(id, data.subarray(BYTES));
  }
  for (let i = 0; i < FRAME; i++) mixed[i] = Math.min(1, Math.max(-1, mixed[i]));
  return new Uint8Array(mixed.buffer);
}

function listen(
  ctx: MainCtx,
  sender: Electron.WebContents,
  key: string,
  source: string,
  pids: () => Set<number>,
  fail: () => void,
) {
  const streams = new Map<number, ReturnType<typeof spawn>>();
  const buffers = new Map<number, Buffer>();
  let closed = false;
  let refresh: ReturnType<typeof setTimeout>;
  async function update() {
    const apps = await playback(pids);
    if (closed) return;
    const selected = playbackStreams(apps, source);
    for (const [id, child] of streams)
      if (!selected.includes(id)) {
        streams.delete(id);
        buffers.delete(id);
        child.kill();
      }
    for (const id of selected) {
      if (streams.has(id)) continue;
      // Target individual playback streams so the huddle never enters the mix.
      const child = spawn(
        'parec',
        [
          '--raw',
          '--format=float32le',
          '--rate=' + RATE,
          '--channels=1',
          '--latency-msec=30',
          '--monitor-stream=' + id,
        ],
        { stdio: ['ignore', 'pipe', 'ignore'] },
      );
      streams.set(id, child);
      let initial: Buffer | undefined;
      child.stdout.on('data', (chunk: Buffer) => {
        if (streams.get(id) !== child) return;
        const old = buffers.get(id) ?? initial;
        const data = old?.length ? Buffer.concat([old, chunk]) : chunk;
        if (!buffers.has(id) && data.length < BYTES * 3) {
          initial = data;
          return;
        }
        initial = undefined;
        buffers.set(id, data.subarray(Math.max(0, Math.floor(data.length / 4) * 4 - BYTES * 6)));
      });
      child.once('error', fail);
      child.stdout.once('error', fail);
      child.once('exit', () => {
        if (streams.get(id) !== child) return;
        streams.delete(id);
        buffers.delete(id);
      });
    }
    refresh = setTimeout(() => void update().catch(fail), 800);
  }
  void update().catch(fail);
  const timer = setInterval(() => {
    if (ctx.settings.shareAudio === true && !sender.isDestroyed())
      ctx.emitTo(sender, 'shareAudio:' + key, mixPlayback(buffers));
  }, 20);
  return () => {
    closed = true;
    clearInterval(timer);
    clearTimeout(refresh);
    for (const child of streams.values()) child.kill();
    streams.clear();
    buffers.clear();
  };
}

let capture: { sender: Electron.WebContents; key: string; close: () => void } | undefined;
export function stopLinuxAudio(sender?: Electron.WebContents, key?: unknown) {
  if (capture && (!sender || (sender === capture.sender && key === capture.key))) capture.close();
}
export function startLinuxAudio(ctx: MainCtx, sender: Electron.WebContents, key: unknown, pids: () => Set<number>) {
  if (process.platform !== 'linux' || capture || sender.isDestroyed() || typeof key !== 'string' || key.length > 64)
    return false;
  const eventKey = key;
  let stop: (() => void) | undefined;
  let selected: string | undefined;
  function sync() {
    const next = ctx.settings.shareAudio === true ? String(ctx.settings.linuxShareApp ?? '') : undefined;
    if (next === selected) return;
    stop?.();
    selected = next;
    if (next === undefined) {
      stop = undefined;
      return;
    }
    const cancel = listen(ctx, sender, eventKey, next, pids, () => {
      if (stop !== cancel) return;
      close();
      if (!sender.isDestroyed()) ctx.emitTo(sender, 'shareAudioEnded:' + eventKey, null);
    });
    stop = cancel;
  }
  const unsubscribe = ctx.onSettingsChange(sync);
  function close() {
    capture = undefined;
    unsubscribe();
    sender.off('destroyed', close);
    sender.off('render-process-gone', close);
    sender.off('did-navigate', close);
    stop?.();
    stop = undefined;
  }
  capture = { sender, key, close };
  sender.once('destroyed', close);
  sender.once('render-process-gone', close);
  sender.once('did-navigate', close);
  sync();
  return true;
}
