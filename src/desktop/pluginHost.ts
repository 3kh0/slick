// Runs plugins' main-process halves and exposes their RPC to the renderer. The
// plugin id comes from the page and is not an identity boundary, so dispatch
// also checks activation.

import { app, dialog, ipcMain, Notification, protocol, session, shell, webContents } from 'electron';
import type { Capability, MainCtx, PopupDetails, ProtocolPrivileges, SlickMainPlugin } from '../shared/main.ts';
import { type PluginSettings, resolveSettings, type SettingsSchema } from '../shared/settings.ts';
import * as blobStore from './blobStore.js';
import { isSlackClient, safeMode } from './bridge.js';
import * as secretStore from './secretStore.js';
import { createAccountNavigation } from './accountNavigation.ts';
import { compileRequestPatterns } from './requestPatterns.ts';
import { pluginPopupOptions } from './popupOptions.ts';
import { isAccountDiagnosticDetails, logAccountEvent } from './accountDiagnostics.ts';

export const accountNavigation = createAccountNavigation(
  () => webContents.getAllWebContents(),
  (listener) => {
    const watch = (_event: Electron.Event, contents: Electron.WebContents) => listener(contents);
    app.on('web-contents-created', watch);
    return () => {
      app.removeListener('web-contents-created', watch);
    };
  },
  (cookieSession, allowed) => {
    const registration = {
      patterns: [
        '*://slack.com/*',
        '*://*.slack.com/*',
        '*://slack-msgs.com/*',
        '*://*.slack-msgs.com/*',
        '*://slack-edge.com/*',
        '*://*.slack-edge.com/*',
      ],
      handler: (details: Electron.OnBeforeRequestListenerDetails) => {
        const contents = details.webContentsId === undefined ? null : webContents.fromId(details.webContentsId);
        if (!contents || contents.session !== cookieSession || !allowed(contents)) return { cancel: true };
      },
    };
    requestHandlers.add(registration);
    installRequestDispatcher();
    return () => {
      requestHandlers.delete(registration);
      installRequestDispatcher();
    };
  },
  logAccountEvent,
);

export type LazyMainPlugin = {
  id: string;
  load: () => Promise<{ default: SlickMainPlugin }>;
};
export type MainPluginEntry = SlickMainPlugin | LazyMainPlugin;

type Registered = {
  id: string;
  plugin: SlickMainPlugin | null;
  load: (() => Promise<{ default: SlickMainPlugin }>) | null;
  ctx: MainCtx | null;
  schema: SettingsSchema;
  defaultEnabled: boolean;
  settings: PluginSettings;
  settingsListeners: Set<(settings: PluginSettings) => void>;
  protocols: Array<{
    scheme: string;
    privileges: ProtocolPrivileges;
    handler: (request: Request) => Response | Promise<Response>;
  }>;
  running: boolean;
  dispose: (() => void | Promise<void>) | null;
  queue: Promise<void>;
};

const registered = new Map<string, Registered>();
let booted = false;
let globallyEnabled = true;

// Shared hooks: one patch with a list of participants, so plugins patching the
// same thing don't silently override each other.

const notificationFilters = new Set<(options: Electron.NotificationConstructorOptions) => boolean>();
let notificationsPatched = false;

function installNotificationFilter() {
  if (notificationsPatched) return;
  notificationsPatched = true;

  const OriginalShow = Notification.prototype.show;
  Notification.prototype.show = function patchedShow(this: Electron.Notification) {
    for (const allow of notificationFilters) {
      let permitted = true;
      try {
        permitted = allow(this as unknown as Electron.NotificationConstructorOptions);
      } catch (error) {
        console.error('[slick] notification filter threw:', error);
      }
      if (!permitted) return;
    }
    return OriginalShow.call(this);
  };
}

const frameListeners = new Set<(frame: Electron.WebFrameMain, contents: Electron.WebContents) => void>();
let framesPatched = false;

function installFrameWatcher() {
  if (framesPatched) return;
  framesPatched = true;

  const watch = (contents: Electron.WebContents) => {
    contents.on('frame-created', (_e, { frame }) => {
      if (!frame) return;
      for (const listener of frameListeners) {
        try {
          listener(frame, contents);
        } catch (error) {
          console.error('[slick] frame listener threw:', error);
        }
      }
    });
  };
  for (const contents of webContents.getAllWebContents()) watch(contents);
  app.on('web-contents-created', (_event, contents) => watch(contents));
}

let displayMediaHandler: Parameters<MainCtx['media']['onDisplayMediaRequest']>[0] | null = null;

type RequestHandler = (details: Electron.OnBeforeRequestListenerDetails) => Electron.CallbackResponse | void;
const requestHandlers = new Set<{ patterns: string[]; handler: RequestHandler }>();

function installRequestDispatcher() {
  const webRequest = session.defaultSession.webRequest;
  if (!requestHandlers.size) {
    webRequest.onBeforeRequest(null);
    return;
  }

  const registrations = [...requestHandlers].map((registration) => ({
    ...registration,
    matches: compileRequestPatterns(registration.patterns),
  }));
  const urls = [...new Set(registrations.flatMap((registration) => registration.patterns))];
  webRequest.onBeforeRequest({ urls }, (details, callback) => {
    let response: Electron.CallbackResponse = {};
    for (const registration of registrations) {
      if (!registration.matches(details.url)) continue;
      let next: Electron.CallbackResponse | void;
      try {
        next = registration.handler(details);
      } catch (error) {
        console.error('[slick] request handler threw:', error);
        continue;
      }
      if (!next) continue;
      if (next.cancel) {
        response = { cancel: true };
        break;
      }
      if (next.redirectURL) response = next;
    }
    callback(response);
  });
}

export function interceptAccountSignIn(sender: Electron.WebContents, url: string): boolean {
  return accountNavigation.interceptSignIn(sender, url);
}

function requireCapability(plugin: SlickMainPlugin, capability: Capability) {
  if (plugin.capabilities?.includes(capability)) return;
  throw new Error(`[slick] ${plugin.id} used "${capability}" without declaring it`);
}

function createCtx(plugin: SlickMainPlugin, entry: () => Registered): MainCtx {
  const id = plugin.id;
  const namespace = `plugin:${id}`;
  const need = (capability: Capability) => requireCapability(plugin, capability);

  return {
    id,
    get settings() {
      return entry().settings;
    },
    onSettingsChange(cb) {
      const listeners = entry().settingsListeners;
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    log: (...args) => {
      if (id !== 'AccountSwitcher') {
        console.log(`[slick] [${id}]`, ...args);
        return;
      }
      try {
        if (args.length === 2 && typeof args[0] === 'string' && isAccountDiagnosticDetails(args[1])) {
          logAccountEvent(args[0], args[1]);
        }
      } catch {}
    },

    emit(event, payload) {
      for (const contents of webContents.getAllWebContents()) {
        if (contents.isDestroyed() || !isSlackClient(contents.mainFrame)) continue;
        try {
          contents.send('slick:plugin-event', id, event, payload);
        } catch {}
      }
    },
    emitTo(contents, event, payload) {
      if (!contents.isDestroyed()) contents.send('slick:plugin-event', id, event, payload);
    },

    storage: {
      list: () => blobStore.list(namespace),
      read: (key) => blobStore.read(namespace, key),
      readAll: (prefix) => blobStore.readAll(namespace, prefix),
      write: (key, value) => blobStore.write(namespace, key, value),
      delete: (key) => blobStore.remove(namespace, key),
      clear: () => blobStore.clear(namespace),
    },

    protocol: {
      register(scheme: string, privileges: ProtocolPrivileges, handler) {
        need('protocol');
        if (booted) throw new Error(`[slick] ${id}: protocols must be declared during boot`);
        protocol.registerSchemesAsPrivileged([{ scheme, privileges: { bypassCSP: true, ...privileges } }]);
        entry().protocols.push({ scheme, privileges, handler });
      },
    },

    net: {
      block(patterns) {
        need('requests');
        const registration = { patterns, handler: () => ({ cancel: true }) };
        requestHandlers.add(registration);
        installRequestDispatcher();
        return () => {
          requestHandlers.delete(registration);
          installRequestDispatcher();
        };
      },
      intercept(patterns, handler) {
        need('requests');
        const registration = { patterns, handler };
        requestHandlers.add(registration);
        installRequestDispatcher();
        return () => {
          requestHandlers.delete(registration);
          installRequestDispatcher();
        };
      },
      async fetch(url, init) {
        need('net');
        const response = await fetch(url, init);
        return { status: response.status, body: await response.text(), setCookie: response.headers.getSetCookie() };
      },
    },

    frames: {
      onFrame(cb) {
        need('frames');
        installFrameWatcher();
        frameListeners.add(cb);
        return () => void frameListeners.delete(cb);
      },
    },

    notifications: {
      filter(predicate) {
        need('notifications');
        installNotificationFilter();
        notificationFilters.add(predicate);
        return () => void notificationFilters.delete(predicate);
      },
    },

    media: {
      onDisplayMediaRequest(handler) {
        need('media');
        displayMediaHandler = handler;
        session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
          let streams: Electron.Streams | null = null;
          try {
            streams = await handler(request);
          } catch (error) {
            console.error(`[slick] ${id} display media handler threw:`, error);
          }
          callback(displayMediaHandler === handler ? streams : null);
        });
        return () => {
          if (displayMediaHandler !== handler) return;
          displayMediaHandler = null;
          session.defaultSession.setDisplayMediaRequestHandler(null);
        };
      },
    },

    switches: {
      append(name, value) {
        need('switches');
        if (booted) throw new Error(`[slick] ${id}: switches can only be set during boot`);
        app.commandLine.appendSwitch(name, value);
      },
    },

    shell: {
      openExternal(url) {
        need('shell');
        const parsed = new URL(url);
        // file:// and custom schemes turn openExternal into local execution.
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error(`[slick] ${id}: refusing to open ${parsed.protocol} externally`);
        }
        return shell.openExternal(parsed.href);
      },
    },

    dialog: {
      async openFile(options) {
        need('dialog');
        const result = await dialog.showOpenDialog({ properties: ['openFile'], ...options });
        return result.canceled ? '' : (result.filePaths[0] ?? '');
      },
    },

    sessions: {
      clients(sender) {
        need('cookies');
        if (sender.session !== session.defaultSession) throw new Error('Account switching requires the Slack session.');
        return webContents
          .getAllWebContents()
          .filter(
            (contents) =>
              !contents.isDestroyed() &&
              contents.session === sender.session &&
              /^https:\/\/app\.slack\.com\/client(?:\/|$)/.test(contents.getURL()),
          );
      },
      navigate(sender, url, pending, mutate, options) {
        need('cookies');
        if (sender.session !== session.defaultSession) throw new Error('Account switching requires the Slack session.');
        return accountNavigation.navigate(sender, url, pending, mutate, options);
      },
      onSignIn(handler) {
        need('cookies');
        return accountNavigation.onSignIn(handler);
      },
    },

    cookies: {
      onChanged(listener) {
        need('cookies');
        const cookies = session.defaultSession.cookies;
        const handler = (_event: Electron.Event, cookie: Electron.Cookie, _cause: string, removed: boolean) =>
          listener(cookie, removed);
        cookies.on('changed', handler);
        return () => cookies.removeListener('changed', handler);
      },
      async get(details) {
        need('cookies');
        return (await session.defaultSession.cookies.get(details))[0] ?? null;
      },
      set(details) {
        need('cookies');
        return session.defaultSession.cookies.set(details);
      },
      remove(url, name) {
        need('cookies');
        return session.defaultSession.cookies.remove(url, name);
      },
    },

    secrets: {
      read(key) {
        need('secrets');
        return secretStore.read(id, key);
      },
      write(key, value) {
        need('secrets');
        return secretStore.write(id, key, value);
      },
      delete(key) {
        need('secrets');
        return secretStore.remove(id, key);
      },
    },
  } as MainCtx;
}

export type PluginMeta = Record<string, { schema: SettingsSchema; defaultEnabled: boolean }>;

export function registerMainPlugins(plugins: MainPluginEntry[], meta: PluginMeta) {
  for (const item of plugins) {
    if (!item?.id || registered.has(item.id)) continue;

    const schema = (meta[item.id]?.schema ?? {}) as SettingsSchema;
    const defaultEnabled = meta[item.id]?.defaultEnabled === true;
    const isLazy = 'load' in item && typeof item.load === 'function';
    const entry: Registered = {
      id: item.id,
      plugin: isLazy ? null : (item as SlickMainPlugin),
      load: isLazy ? item.load : null,
      schema,
      defaultEnabled,
      settingsListeners: new Set<(settings: PluginSettings) => void>(),
      settings: resolveSettings(schema, defaultEnabled, undefined),
      protocols: [],
      running: false,
      dispose: null,
      queue: Promise.resolve(),
      ctx: null,
    };

    if (entry.plugin) entry.ctx = createCtx(entry.plugin, () => entry);
    registered.set(item.id, entry);
  }
}

/** Before app.whenReady(). Safe mode skips main halves: they can stop the app starting. */
export function bootMainPlugins() {
  if (safeMode()) {
    console.warn('[slick] safe mode: main-process plugin halves will not run');
    return;
  }
  for (const [id, entry] of registered) {
    if (!entry.plugin || !entry.ctx) continue;
    // Schemes must be declared before ready even if the plugin is off, so a
    // later enable can install the handler.
    if (!isActive(entry) && !entry.plugin.capabilities.includes('protocol')) continue;
    try {
      entry.plugin.boot?.(entry.ctx);
    } catch (error) {
      console.error(`[slick] ${id} boot failed:`, error);
    }
  }
}

export async function readyMainPlugins() {
  booted = true;
  if (safeMode()) return;
  await Promise.all([...registered.values()].map((entry) => reconcile(entry)));
}

export function windowCreated(window: Electron.BrowserWindow) {
  if (safeMode()) return;
  for (const [id, entry] of registered) {
    if (!isActive(entry) || !entry.running || !entry.plugin || !entry.ctx) continue;
    try {
      entry.plugin.window?.(entry.ctx, window);
    } catch (error) {
      console.error(`[slick] ${id} window hook failed:`, error);
    }
  }
}

export function popupOptionsFromPlugins(details: PopupDetails): Electron.BrowserWindowConstructorOptions {
  if (safeMode()) return {};
  const plugins = [];
  for (const [id, entry] of registered) {
    const { plugin, ctx } = entry;
    if (!isActive(entry) || !entry.running || !plugin?.popup || !ctx) continue;
    plugins.push({ id, popup: plugin.popup.bind(plugin, ctx) });
  }
  return pluginPopupOptions(details, plugins);
}

function isActive(entry: Registered): boolean {
  return globallyEnabled && entry.settings.enabled === true;
}

async function start(entry: Registered) {
  if (entry.running || !isActive(entry)) return;

  if (!entry.plugin && entry.load) {
    try {
      const mod = await entry.load();
      entry.plugin = mod.default;
      entry.ctx = createCtx(entry.plugin, () => entry);
    } catch (error) {
      console.error(`[slick] ${entry.id} load failed:`, error);
      return;
    }
    if (!isActive(entry)) return;
  }
  if (!entry.plugin || !entry.ctx) return;

  const installedSchemes: string[] = [];
  try {
    for (const registration of entry.protocols) {
      session.defaultSession.protocol.handle(registration.scheme, registration.handler);
      installedSchemes.push(registration.scheme);
    }
    const dispose = await entry.plugin.ready?.(entry.ctx);
    entry.dispose = typeof dispose === 'function' ? dispose : null;
    entry.running = true;
  } catch (error) {
    for (const scheme of installedSchemes) session.defaultSession.protocol.unhandle(scheme);
    console.error(`[slick] ${entry.id} ready failed:`, error);
  }
}

async function stop(entry: Registered) {
  if (!entry.running) return;
  entry.running = false;
  try {
    await entry.dispose?.();
  } catch (error) {
    console.error(`[slick] ${entry.id} dispose failed:`, error);
  }
  entry.dispose = null;
  entry.settingsListeners.clear();
  for (const registration of entry.protocols) session.defaultSession.protocol.unhandle(registration.scheme);
}

function reconcile(entry: Registered): Promise<void> {
  entry.queue = entry.queue.then(() => (isActive(entry) ? start(entry) : stop(entry)));
  return entry.queue;
}

export function updateSettings(stored: { enabled?: boolean; plugins?: Record<string, Record<string, unknown>> }) {
  const previousGlobal = globallyEnabled;
  globallyEnabled = stored.enabled !== false;
  for (const entry of registered.values()) {
    const wasActive = previousGlobal && entry.settings.enabled === true;
    const previous = JSON.stringify(entry.settings);
    entry.settings = resolveSettings(entry.schema, entry.defaultEnabled, stored.plugins?.[entry.id]);
    const active = isActive(entry);
    if (booted && wasActive !== active) {
      void reconcile(entry);
    } else if (active && JSON.stringify(entry.settings) !== previous) {
      for (const listener of entry.settingsListeners) {
        try {
          listener(entry.settings);
        } catch (error) {
          console.error(`[slick] ${entry.id} settings listener threw:`, error);
        }
      }
    }
  }
}

export function setupPluginRpc() {
  const preloadEvents = new Set([
    'preload.start',
    'preload.original-ready',
    'preload.handoff-applied',
    'preload.failed',
    'preload.ready',
  ]);
  ipcMain.on('slick:account-diagnostic', (event, name: unknown) => {
    if (isSlackClient(event.senderFrame) && typeof name === 'string' && preloadEvents.has(name))
      logAccountEvent(name, { webContentsId: event.sender.id });
  });
  ipcMain.on('slick:account-handoff', (event) => {
    event.returnValue = isSlackClient(event.senderFrame) ? accountNavigation.takeHandoff(event.sender) : null;
  });
  ipcMain.handle('slick:plugin-rpc', async (event, id: string, method: string, args: unknown[]) => {
    if (!isSlackClient(event.senderFrame)) throw new Error('[slick] rejected sender');

    const entry = registered.get(id);
    if (!entry) throw new Error(`[slick] no main module for ${id}`);
    await entry.queue;
    if (!isActive(entry) || !entry.running || !entry.plugin || !entry.ctx) throw new Error(`[slick] ${id} is disabled`);

    const rpc = entry.plugin.rpc ?? {};
    // Own properties only, so "constructor"/"toString" don't resolve via the prototype.
    if (!Object.hasOwn(rpc, method)) throw new Error(`[slick] unknown method: ${id}.${method}`);
    if (!Array.isArray(args)) throw new Error('[slick] bad args');

    return rpc[method](entry.ctx, args, event.sender);
  });
}

export function setupBlobRpc() {
  const methods: Record<string, (args: any[]) => unknown> = {
    blobList: ([namespace]) => blobStore.list(String(namespace)),
    blobRead: ([namespace, key]) => blobStore.read(String(namespace), String(key)),
    blobReadAll: ([namespace, prefix]) => blobStore.readAll(String(namespace), prefix ? String(prefix) : ''),
    blobWrite: ([namespace, key, value]) => blobStore.write(String(namespace), String(key), String(value)),
    blobDelete: ([namespace, key]) => blobStore.remove(String(namespace), String(key)),
    blobClear: ([namespace]) => blobStore.clear(String(namespace)),
  };
  return methods;
}
