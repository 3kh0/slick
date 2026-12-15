export type Target = { id: string; type: string; url: string; title: string; webSocketDebuggerUrl?: string };

const SLACK_CLIENT = 'https://app.slack.com/client';
export const READY_EXPRESSION = 'globalThis.__slickPluginManager?.ready === true';

export async function listTargets(port: number): Promise<Target[]> {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2_000) });
  return (await response.json()) as Target[];
}

export function slackPages(targets: Target[]): Target[] {
  return targets.filter((t) => t.type === 'page' && t.url.startsWith(SLACK_CLIENT) && t.webSocketDebuggerUrl);
}

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

export class CdpSession {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Set<(params: any) => void>>();
  readonly closed: Promise<void>;

  private ws: WebSocket;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => this.receive(String(event.data)));
    this.closed = new Promise((resolve) =>
      ws.addEventListener('close', () => {
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error('CDP connection closed'));
        }
        this.pending.clear();
        resolve();
      }),
    );
  }

  static connect(url: string, timeoutMs = 5_000): Promise<CdpSession> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`timed out connecting to ${url}`));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CdpSession(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`could not connect to ${url}`));
      });
    });
  }

  private receive(data: string) {
    const message = JSON.parse(data);
    if (message.id !== undefined) {
      const p = this.pending.get(message.id);
      if (!p) return;
      this.pending.delete(message.id);
      clearTimeout(p.timer);
      if (message.error) p.reject(new Error(message.error.message));
      else p.resolve(message.result);
    } else if (message.method) {
      for (const listener of this.listeners.get(message.method) ?? []) listener(message.params);
    }
  }

  send<T = any>(method: string, params: object = {}, timeoutMs = 30_000): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, listener: (params: any) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) this.listeners.set(method, (set = new Set()));
    set.add(listener);
    return () => set.delete(listener);
  }

  close() {
    this.ws.close();
  }
}

// The target list's order changes with use, so fall back to the id rather than the first entry.
export function pickPage(pages: Target[], preferred?: string): Target | undefined {
  return (
    pages.find((page) => preferred && page.id === preferred) ?? pages.toSorted((a, b) => (a.id < b.id ? -1 : 1))[0]
  );
}

export async function connectPage(port: number, preferred?: string): Promise<CdpSession> {
  const page = pickPage(slackPages(await listTargets(port)), preferred);
  if (!page) throw new Error(`no Slack page on port ${port}`);
  return CdpSession.connect(page.webSocketDebuggerUrl!);
}

export class EvaluationError extends Error {}

type RemoteObject = {
  type: string;
  subtype?: string;
  value?: unknown;
  unserializableValue?: string;
  description?: string;
  objectId?: string;
  preview?: { properties: { name: string; type: string; value?: string }[]; overflow?: boolean };
};

function unwrap(result: any): RemoteObject {
  if (result.exceptionDetails) {
    const details = result.exceptionDetails;
    const thrown = details.exception;
    const value = thrown?.value === undefined ? undefined : String(thrown.value);
    throw new EvaluationError(thrown?.description ?? value ?? details.text ?? 'evaluation failed');
  }
  return result.result;
}

// replMode awaits only its own wrapper, so a promise the code returns needs a second await.
async function evaluateRemote(session: CdpSession, expression: string, timeoutMs: number): Promise<RemoteObject> {
  const params = { expression, awaitPromise: true, replMode: true, userGesture: true, generatePreview: true };
  const remote = unwrap(await session.send('Runtime.evaluate', params, timeoutMs));
  if (remote.subtype !== 'promise') return remote;
  return unwrap(
    await session.send('Runtime.awaitPromise', { promiseObjectId: remote.objectId, generatePreview: true }, timeoutMs),
  );
}

async function valueOf(session: CdpSession, remote: RemoteObject, timeoutMs: number): Promise<unknown> {
  if (!remote.objectId) return remote.value;
  const result = await session.send(
    'Runtime.callFunctionOn',
    { objectId: remote.objectId, functionDeclaration: 'function () { return this; }', returnByValue: true },
    timeoutMs,
  );
  return unwrap(result).value;
}

export async function evaluate<T = unknown>(session: CdpSession, expression: string, timeoutMs = 30_000): Promise<T> {
  return (await valueOf(session, await evaluateRemote(session, expression, timeoutMs), timeoutMs)) as T;
}

function describe(remote: RemoteObject): string {
  const name = remote.description ?? remote.type;
  if (!remote.preview || remote.subtype === 'error') return name;
  const properties = remote.preview.properties.map((p) => `${p.name}: ${p.value || p.type}`);
  if (remote.preview.overflow) properties.push('...');
  return properties.length ? `${name} { ${properties.join(', ')} }` : name;
}

// JSON where the value survives it, otherwise the description DevTools would show.
export async function evaluateText(session: CdpSession, expression: string, timeoutMs = 30_000): Promise<string> {
  const remote = await evaluateRemote(session, expression, timeoutMs);
  if (remote.type === 'undefined') return '';
  if (remote.unserializableValue) return remote.unserializableValue;
  if (typeof remote.value === 'string') return remote.value;
  if (!remote.objectId) return remote.type === 'symbol' ? describe(remote) : JSON.stringify(remote.value, null, 2);
  if (remote.type !== 'object' || (remote.subtype && remote.subtype !== 'array')) return describe(remote);
  try {
    return JSON.stringify(await valueOf(session, remote, timeoutMs), null, 2);
  } catch {
    return describe(remote);
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitForReady(
  find: () => { port: number; target?: string } | null,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = 'no dev app is running for this checkout';
  while (Date.now() < deadline) {
    const app = find();
    if (!app) {
      await sleep(500);
      continue;
    }
    try {
      const session = await connectPage(app.port, app.target);
      try {
        if (await evaluate<boolean>(session, READY_EXPRESSION, 5_000)) return;
        last = 'Slick has not loaded yet';
      } finally {
        session.close();
      }
    } catch (error) {
      last = (error as Error).message;
    }
    await sleep(500);
  }
  throw new Error(`not ready after ${Math.round(timeoutMs / 1000)} s: ${last}`);
}

export type Rect = { x: number; y: number; width: number; height: number };

export async function elementRect(session: CdpSession, selector: string): Promise<Rect> {
  const rect = await evaluate<Rect | null>(
    session,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`,
  );
  if (!rect) throw new Error(`no element matches ${selector}`);
  if (!rect.width || !rect.height) throw new Error(`${selector} has no size; is it visible?`);
  return rect;
}

export async function screenshot(session: CdpSession, selector?: string): Promise<Buffer> {
  const clip = selector ? { ...(await elementRect(session, selector)), scale: 1 } : undefined;
  const { data } = await session.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  return Buffer.from(data, 'base64');
}

// A blurred window drops synthetic input.
export function emulateFocus(session: CdpSession) {
  return session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
}

export async function click(session: CdpSession, selector: string): Promise<void> {
  const r = await elementRect(session, selector);
  const x = r.x + r.width / 2;
  const y = r.y + r.height / 2;
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

const KEYS: Record<string, { code: string; keyCode: number; text?: string }> = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { code: 'Escape', keyCode: 27 },
  Tab: { code: 'Tab', keyCode: 9 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  Space: { code: 'Space', keyCode: 32, text: ' ' },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
};
const MODIFIERS: Record<string, number> = { Alt: 1, Ctrl: 2, Control: 2, Meta: 4, Cmd: 4, Shift: 8 };

export type KeyPress = {
  key: string;
  code: string;
  windowsVirtualKeyCode: number;
  modifiers: number;
  text?: string;
};

export function parseKey(spec: string): KeyPress {
  const parts = spec.split('+');
  const name = parts.pop()!;
  let modifiers = 0;
  for (const part of parts) {
    const bit = MODIFIERS[part];
    if (!bit) throw new Error(`unknown modifier "${part}" in ${spec}`);
    modifiers |= bit;
  }
  const known = KEYS[name === ' ' ? 'Space' : name];
  if (known) {
    const key = name === 'Space' ? ' ' : name;
    return {
      key,
      code: known.code,
      windowsVirtualKeyCode: known.keyCode,
      modifiers,
      text: modifiers ? undefined : known.text,
    };
  }
  if (name.length !== 1) throw new Error(`unknown key "${name}"`);
  const upper = name.toUpperCase();
  const isLetter = upper >= 'A' && upper <= 'Z';
  const isDigit = name >= '0' && name <= '9';
  const shifted = (modifiers & 8) !== 0;
  const char = isLetter ? (shifted ? upper : upper.toLowerCase()) : name;
  return {
    key: char,
    code: isLetter ? `Key${upper}` : isDigit ? `Digit${name}` : '',
    windowsVirtualKeyCode: isLetter || isDigit ? upper.charCodeAt(0) : 0,
    modifiers,
    text: modifiers & ~8 ? undefined : char,
  };
}

// On macOS, Chromium only performs editing shortcuts that carry their editor command.
const MAC_EDIT_COMMANDS: Record<string, string> = { a: 'selectAll', c: 'copy', x: 'cut', v: 'paste', z: 'undo' };

export async function press(session: CdpSession, spec: string): Promise<void> {
  const k = parseKey(spec);
  const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.windowsVirtualKeyCode, modifiers: k.modifiers };
  const command = process.platform === 'darwin' && k.modifiers === 4 ? MAC_EDIT_COMMANDS[k.key] : undefined;
  await session.send('Input.dispatchKeyEvent', {
    type: k.text ? 'keyDown' : 'rawKeyDown',
    ...base,
    text: k.text,
    ...(command ? { commands: [command] } : {}),
  });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

export function insertText(session: CdpSession, text: string) {
  return session.send('Input.insertText', { text });
}
