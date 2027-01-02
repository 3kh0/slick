// Installs before Slack's bundle evaluates: the chunk-array global becomes an
// accessor so its `push` can be wrapped the moment Slack creates it, and every
// module factory is wrapped as it arrives. Modules register as Slack itself
// initializes them, so Slick never changes load order.

import type { Chunk, Exports, ModuleFactory, WebpackModule, WebpackRequire } from './webpackTypes.ts';

const global = globalThis as any;

let webpackRequire: WebpackRequire | null = null;

const moduleRegistry = new Map<PropertyKey, Exports>();
/** Unwrapped factories, so .toString() is the original source. */
const moduleFactories = new Map<string, ModuleFactory>();
const exportOwners = new WeakMap<object, string>();
let ownersIndexedFor = 0;

function isIndexable(value: any): boolean {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function registerExportOwner(moduleId: string, exports: any) {
  if (!isIndexable(exports)) return;
  if (!exportOwners.has(exports)) exportOwners.set(exports, moduleId);
  for (const key in exports) {
    if (!Object.hasOwn(exports, key)) continue;
    try {
      const value = exports[key];
      if (isIndexable(value) && !exportOwners.has(value)) exportOwners.set(value, moduleId);
    } catch {}
  }
}

type SimpleMatcher = (exp: any) => boolean;
type ExportMatcher<T> = (exp: any) => exp is T;

/** Slack exports most things as namespace members, so check each own property too. */
function matchExportOrProps(exports: any, matcher: SimpleMatcher): any {
  try {
    if (matcher(exports)) return exports;
  } catch {}
  if (exports && typeof exports === 'object') {
    for (const key in exports) {
      if (!Object.hasOwn(exports, key)) continue;
      try {
        if (matcher(exports[key])) return exports[key];
      } catch {}
    }
  }
  return undefined;
}

export type ExportEntries = { readonly keys: readonly string[]; readonly values: readonly unknown[] };

// One walk per module for readers; anything that may change the exports forgets it.
let walkedExports: object | undefined;
let walkedEntries: ExportEntries | undefined;

function forgetExportEntries(): void {
  walkedExports = undefined;
  walkedEntries = undefined;
  candidatesFor = undefined;
}

/** Own enumerable exports in Object.keys order, skipping getters that throw. */
function exportEntries(exports: object): ExportEntries {
  if (walkedExports === exports) return walkedEntries!;
  const keys = Object.keys(exports);
  const values: unknown[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    let value: unknown;
    try {
      value = (exports as any)[key];
    } catch {
      continue;
    }
    if (values.length !== i) keys[values.length] = key;
    values.push(value);
  }
  if (keys.length !== values.length) keys.length = values.length;
  walkedExports = exports;
  walkedEntries = { keys, values };
  return walkedEntries;
}

function matchEntries(exports: any, matcher: SimpleMatcher): any {
  try {
    if (matcher(exports)) return exports;
  } catch {}
  if (exports && typeof exports === 'object') {
    for (const value of exportEntries(exports).values) {
      try {
        if (matcher(value)) return value;
      } catch {}
    }
  }
  return undefined;
}

// Patchers and load callbacks that only read exports through exportEntries.
const sharedWalkReaders = new WeakSet<object>();

const pendingMatchers = new Map<symbol, { matcher: SimpleMatcher; resolve: (exp: any) => void }>();

export function waitForExport<T>(matcher: ExportMatcher<T>): Promise<T>;
export function waitForExport<T>(matcher: SimpleMatcher): Promise<T>;
export function waitForExport(matcher: SimpleMatcher): Promise<any> {
  const existing = getExport(matcher);
  if (existing !== undefined) return Promise.resolve(existing);

  return waitForFutureExport(matcher);
}

type ExportLookup<T> = { found: true; value: T } | { found: false; promise: Promise<T> };

/** One scan, with a synchronous hit for callers that must render immediately. */
export function getExportOrWait<T>(matcher: ExportMatcher<T>): ExportLookup<T>;
export function getExportOrWait<T>(matcher: SimpleMatcher): ExportLookup<T>;
export function getExportOrWait(matcher: SimpleMatcher): ExportLookup<any> {
  const value = getExport(matcher);
  return value !== undefined ? { found: true, value } : { found: false, promise: waitForFutureExport(matcher) };
}

function waitForFutureExport(matcher: SimpleMatcher): Promise<any> {
  return new Promise((resolve) => {
    const id = Symbol();
    pendingMatchers.set(id, {
      matcher,
      resolve: (exp) => {
        pendingMatchers.delete(id);
        resolve(exp);
      },
    });
  });
}

function checkPendingMatchers(exports: any) {
  for (const [, pending] of pendingMatchers) {
    const found = matchEntries(exports, pending.matcher);
    if (found !== undefined) pending.resolve(found);
  }
}

const moduleLoadCallbacks: ((exports: any) => void)[] = [];

export function onModuleLoaded(cb: (exports: any) => void): void {
  moduleLoadCallbacks.push(cb);
}

/** Fire `cb` for every match, loaded and future: Slack may load several copies of React. */
export function forEachExport(matcher: SimpleMatcher, cb: (exp: any) => void): void {
  const seen = new WeakSet<object>();
  const fire = (found: any) => {
    if (!isIndexable(found)) return;
    if (seen.has(found)) return;
    seen.add(found);
    cb(found);
  };

  for (const exports of moduleRegistry.values()) {
    const found = matchExportOrProps(exports, matcher);
    if (found !== undefined) fire(found);
  }
  const onLoad = (exports: any) => {
    const found = matchEntries(exports, matcher);
    if (found === undefined) return;
    // The callback may change the exports it was handed.
    forgetExportEntries();
    fire(found);
  };
  sharedWalkReaders.add(onLoad);
  onModuleLoaded(onLoad);
}

type ModuleExportsPatcher = (exports: any, moduleId: string) => any | undefined;
const moduleExportsPatchers = new Set<ModuleExportsPatcher>();

/** Inspect or replace a module's exports the moment it finishes initializing. */
export function patchModuleExports(patcher: ModuleExportsPatcher): () => void {
  moduleExportsPatchers.add(patcher);
  return () => moduleExportsPatchers.delete(patcher);
}

/** Like patchModuleExports for object exports, reading them through one walk shared with other readers. */
export function patchModuleExportEntries(
  patcher: (exports: object, entries: ExportEntries, moduleId: string) => any | undefined,
): () => void {
  const reader: ModuleExportsPatcher = (exports, moduleId) => {
    if (!exports || typeof exports !== 'object') return;
    return patcher(exports, exportEntries(exports), moduleId);
  };
  sharedWalkReaders.add(reader);
  return patchModuleExports(reader);
}

// So each walk reads a function's name once and patchers visit only possible matches.
const wantedNames = new Map<string, number>();
let wantedVersion = 0;
type NamedExport = { index: number; name?: unknown; error?: unknown };
let candidatesFor: { entries: ExportEntries; version: number; candidates: NamedExport[] } | undefined;

function namedExportCandidates(entries: ExportEntries): NamedExport[] {
  if (candidatesFor?.entries === entries && candidatesFor.version === wantedVersion) return candidatesFor.candidates;
  const candidates: NamedExport[] = [];
  const { values } = entries;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (typeof value !== 'function') continue;
    let name: unknown;
    try {
      name = value.name;
    } catch (error) {
      candidates.push({ index, error });
      continue;
    }
    if (wantedNames.has(name as string)) candidates.push({ index, name });
  }
  candidatesFor = { entries, version: wantedVersion, candidates };
  return candidates;
}

export function patchExportFunction(
  name: string | readonly string[],
  wrap: (original: (...args: any[]) => any) => (...args: any[]) => any,
): () => void {
  const names = typeof name === 'string' ? [name] : name;
  for (const wanted of names) wantedNames.set(wanted, (wantedNames.get(wanted) ?? 0) + 1);
  wantedVersion++;
  const stop = patchModuleExportEntries((exports, entries) => {
    const { keys, values } = entries;
    let descriptors: PropertyDescriptorMap | undefined;
    let next = keys.length;
    for (const candidate of namedExportCandidates(entries)) {
      if ('error' in candidate) throw candidate.error;
      if (!names.includes(candidate.name as string)) continue;
      // Webpack defines namespace exports as non-configurable getters, so the
      // property cannot be reassigned; the exports object has to be rebuilt.
      forgetExportEntries();
      descriptors = Object.getOwnPropertyDescriptors(exports);
      descriptors[keys[candidate.index]] = {
        value: wrap(values[candidate.index] as any),
        enumerable: true,
        configurable: true,
        writable: true,
      };
      next = candidate.index + 1;
      break;
    }
    // A wrap is foreign code, so the rest is read live.
    for (let i = next; i < keys.length; i++) {
      let value: any;
      try {
        value = (exports as any)[keys[i]];
      } catch {
        continue;
      }
      if (typeof value !== 'function' || !names.includes(value.name)) continue;
      descriptors![keys[i]] = { value: wrap(value), enumerable: true, configurable: true, writable: true };
    }
    if (descriptors) return Object.create(Object.getPrototypeOf(exports), descriptors);
  });
  let stopped = false;
  return () => {
    if (stopped) return stop();
    stopped = true;
    for (const wanted of names) {
      const count = wantedNames.get(wanted)! - 1;
      if (count) wantedNames.set(wanted, count);
      else wantedNames.delete(wanted);
    }
    wantedVersion++;
    return stop();
  };
}

// Consumers capture these at module init, so only a boot-time wrapper can reach them.
export const HOOKABLE_EXPORTS = [
  'canEditMessage',
  'canDeleteMessageHelper',
  'canPlaySound',
  'isBackDisabledForMainWindow',
  'isForwardDisabledForMainWindow',
] as const;
export type HookableExport = (typeof HOOKABLE_EXPORTS)[number];
export type ExportWrapper = (original: (...args: any[]) => any) => (...args: any[]) => any;

// Each change stores a new array, so a wrapper chain is cached against the array it was built from.
const exportHooks = new Map<string, ExportWrapper[]>();
let exportHooksInstalled = false;

export function installExportHooks(): void {
  if (exportHooksInstalled) return;
  exportHooksInstalled = true;
  patchExportFunction(HOOKABLE_EXPORTS, (original) => {
    const name = original.name;
    let chain = original;
    let builtFrom: ExportWrapper[] | undefined;
    return function hookedExport(...args: any[]) {
      const wrappers = exportHooks.get(name);
      if (!wrappers?.length) return original(...args);
      if (wrappers !== builtFrom) {
        chain = wrappers.reduce((fn, wrap) => wrap(fn), original);
        builtFrom = wrappers;
      }
      return chain(...args);
    };
  });
}

export function hookExport(name: HookableExport, wrap: ExportWrapper): () => void {
  if (!HOOKABLE_EXPORTS.includes(name)) throw new Error(`[slick] ${name} is not a hookable export`);
  const list = exportHooks.get(name) ?? [];
  exportHooks.set(name, [...list, wrap]);
  return () =>
    exportHooks.set(
      name,
      (exportHooks.get(name) ?? []).filter((entry) => entry !== wrap),
    );
}

/** Discover initialized modules without evaluating any factory again. */
function registerModule(moduleId: PropertyKey, module: WebpackModule): void {
  let moduleExports = module.exports;
  forgetExportEntries();
  try {
    for (const patcher of moduleExportsPatchers) {
      try {
        const replaced = patcher(moduleExports, String(moduleId));
        if (replaced !== undefined && replaced !== moduleExports) {
          module.exports = replaced;
          moduleExports = replaced;
        }
      } catch (error) {
        console.error('[slick] module exports patcher threw:', error);
      }
      if (!sharedWalkReaders.has(patcher)) forgetExportEntries();
    }

    moduleRegistry.set(moduleId, moduleExports);
    checkPendingMatchers(moduleExports);
    for (const cb of moduleLoadCallbacks) {
      try {
        cb(moduleExports);
      } catch (error) {
        console.error('[slick] module load callback threw:', error);
      }
      if (!sharedWalkReaders.has(cb)) forgetExportEntries();
    }
  } finally {
    forgetExportEntries();
  }
}

function wrapModuleFactory(moduleId: PropertyKey, factory: ModuleFactory): ModuleFactory {
  if ((factory as any).__slickWrapped) return factory;

  moduleFactories.set(String(moduleId), factory);

  const wrapped = function slickModuleFactory(module: WebpackModule, exports: Exports, require: WebpackRequire): any {
    const result = factory.call(exports, module, exports, require);

    registerModule(moduleId, module);

    return result;
  };

  (wrapped as any).__slickWrapped = true;
  return wrapped;
}

type PushFn = (...items: Chunk[]) => number;

// A runtime's push forwards to the native push, so the defineProperty trap sees wrapped chunks again.
const wrappedChunks = new WeakSet<Chunk>();

type ChunkListener = (factories: ModuleFactory[]) => readonly string[];
const chunkListeners = new Map<string, ChunkListener>();

export function preloadAfterChunk(name: string, listener: ChunkListener) {
  chunkListeners.set(name, listener);
}

function notifyChunkListeners(ids: PropertyKey[], modules: Chunk[1]) {
  for (const id of ids) {
    const listener = chunkListeners.get(String(id));
    if (!listener) continue;
    chunkListeners.delete(String(id));
    const factories = Object.values(modules).filter((f) => typeof f === 'function');
    // Give the runtime time to register this chunk before requesting its dependencies.
    queueMicrotask(() => {
      try {
        const loader = webpackRequire;
        if (typeof loader?.e !== 'function' || typeof loader.u !== 'function' || !loader.p) return;
        const names = listener(factories);
        for (const name of names) {
          // Unknown chunks also get a filename, but without a build hash.
          const file = loader.u(name);
          if (typeof file !== 'string' || !file.includes(name + '.') || !/\.[a-f0-9]+(?:\.min)?\.js(?:\?|$)/.test(file))
            return;
        }
        void Promise.all(names.map(async (name) => loader.e(name))).catch(() => {});
      } catch {}
    });
  }
}

function wrapChunk(value: unknown): void {
  if (!Array.isArray(value) || value.length < 2) return;
  const chunk = value as Chunk;
  if (wrappedChunks.has(chunk)) return;
  wrappedChunks.add(chunk);
  const [ids, modules, runtime] = chunk;
  if (modules && typeof modules === 'object') {
    if (chunkListeners.size && Array.isArray(ids)) notifyChunkListeners(ids, modules);
    for (const moduleId of Object.keys(modules)) {
      const factory = modules[moduleId];
      if (typeof factory === 'function') modules[moduleId] = wrapModuleFactory(moduleId, factory);
    }
  }
  // The chunk's runtime callback receives __webpack_require__.
  if (typeof runtime === 'function' && !webpackRequire) {
    chunk[2] = function slickRuntime(require: WebpackRequire) {
      if (!webpackRequire) {
        webpackRequire = require;
        global.__slickWebpackRequire = require;
      }
      return runtime(require);
    };
  }
}

function wrapPush(originalPush: PushFn): PushFn {
  return function slickPush(this: any, ...chunks: Chunk[]): number {
    for (const chunk of chunks) wrapChunk(chunk);
    return originalPush.apply(this, chunks);
  };
}

// Slack has migrated from webpack to rspack, then to its Gantry v2 shell; all
// globals are hooked because which one is live depends on the build being served.
export const CHUNK_GLOBALS = ['webpackChunkwebapp', 'rspackChunkwebapp', 'rspackChunkGantryV2'];

function installHook(globalName: string, allowExisting: boolean) {
  const existingQueue = allowExisting && Array.isArray(global[globalName]) ? (global[globalName] as Chunk[]) : [];
  const wrappedPushes = new WeakMap<PushFn, PushFn>();
  const proxies = new WeakMap<Chunk[], Chunk[]>();
  const wrapArray = (array: Chunk[]): Chunk[] => {
    const existing = proxies.get(array);
    if (existing) return existing;
    for (const chunk of array) wrapChunk(chunk);
    const queue = new Proxy(array, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (key !== 'push' || typeof value !== 'function' || value === Array.prototype.push) return value;
        // Preserve Proxy invariants if a runtime freezes its own push property.
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        if (descriptor && !descriptor.configurable && 'value' in descriptor && !descriptor.writable) return value;
        let wrapped = wrappedPushes.get(value);
        if (!wrapped) {
          wrapped = wrapPush(value);
          wrappedPushes.set(value, wrapped);
        }
        return wrapped;
      },
      defineProperty(target, key, descriptor) {
        if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key)) {
          // Native push writes indexed properties before the runtime attaches.
          wrapChunk(descriptor.value);
        }
        return Reflect.defineProperty(target, key, descriptor);
      },
    });
    proxies.set(array, queue);
    proxies.set(queue, queue);
    return queue;
  };
  let backing = wrapArray(existingQueue);

  Object.defineProperty(global, globalName, {
    configurable: true,
    enumerable: true,
    get() {
      return backing;
    },
    set(array: Chunk[]) {
      if (array === backing) return;
      if (!Array.isArray(array)) throw new TypeError(`[slick] ${globalName} must be a chunk array`);
      backing = wrapArray(array);
    },
  });
}

export function installWebpackHooks({ allowExisting = false } = {}) {
  const descriptors = new Map(CHUNK_GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(global, name)]));
  for (const [name, descriptor] of descriptors) {
    if (descriptor && !descriptor.configurable) throw new Error(`[slick] ${name} cannot be intercepted`);
  }

  const installed: string[] = [];
  try {
    for (const name of CHUNK_GLOBALS) {
      installHook(name, allowExisting);
      installed.push(name);
      const queue = global[name] as Chunk[];
      // Violentmonkey may arrive after the shell runtime. An empty chunk only
      // captures its require function; existing modules are never re-executed.
      if (allowExisting && queue.push !== Array.prototype.push) {
        queue.push([
          [`slick-userscript-capture:${name}`],
          {},
          (require) => {
            if (!webpackRequire) {
              webpackRequire = require;
              global.__slickWebpackRequire = require;
            }
            for (const [id, factory] of Object.entries(require.m ?? {})) {
              if (typeof factory === 'function') require.m[id] = wrapModuleFactory(id, factory);
            }
            for (const [id, module] of Object.entries(require.c ?? {}) as [string, WebpackModule][]) {
              if (module && 'exports' in module) registerModule(id, module);
            }
          },
        ]);
      }
    }
  } catch (error) {
    for (const name of installed) {
      const descriptor = descriptors.get(name);
      if (descriptor) Object.defineProperty(global, name, descriptor);
      else delete global[name];
    }
    throw error;
  }
}

export function getExport<T>(matcher: ExportMatcher<T>): T | undefined;
export function getExport<T>(matcher: SimpleMatcher): T | undefined;
export function getExport<T>(matcher: SimpleMatcher, all: true): T[];
export function getExport(matcher: SimpleMatcher, all = false) {
  const results = all ? new Set<any>() : undefined;

  for (const exports of moduleRegistry.values()) {
    // Most lookups need one result. Avoid a candidate array for every module
    // and do not invoke namespace getters when the namespace itself matches.
    let matched = false;
    try {
      matched = matcher(exports);
    } catch {}
    if (matched) {
      if (!results) return exports;
      results.add(exports);
    }
    // Primitive exports are values, not namespaces. Enumerating a string
    // boxes it and offers every character as a spurious export candidate.
    if (!isIndexable(exports)) continue;
    for (const key in exports) {
      if (!Object.hasOwn(exports, key)) continue;
      let candidate: any;
      try {
        candidate = exports[key];
        if (!matcher(candidate)) continue;
      } catch {
        continue;
      }
      if (!results) return candidate;
      results.add(candidate);
    }
  }
  return results ? [...results] : undefined;
}

export function getByProps<T>(props: string[]): T | undefined;
export function getByProps<T>(props: string[], all: true): T[];
export function getByProps(props: string[], all = false) {
  const matcher = (exp: any) => exp && typeof exp === 'object' && props.every((prop) => prop in exp);
  return all ? getExport(matcher, true) : getExport(matcher);
}

export function getModuleSource(id: PropertyKey): string {
  const factory = moduleFactories.get(String(id));
  if (!factory) throw new Error(`[slick] no module with id: ${String(id)}`);
  return factory.toString();
}

export function* moduleSources(): Generator<[id: string, source: string]> {
  for (const [id, factory] of moduleFactories) yield [id, factory.toString()];
}

export function findModuleId(value: any): string | undefined {
  if (!isIndexable(value)) return undefined;
  if (ownersIndexedFor !== moduleRegistry.size) {
    for (const [id, exports] of moduleRegistry) registerExportOwner(String(id), exports);
    ownersIndexedFor = moduleRegistry.size;
  }
  return exportOwners.get(value);
}

export function getValueSource(value: any): string {
  const id = findModuleId(value);
  if (id !== undefined) return getModuleSource(id);
  if (typeof value === 'function') return value.toString();
  throw new Error('[slick] no module or source for value', { cause: value });
}

export function allExports(): [string, any][] {
  return [...moduleRegistry.entries()].map(([id, exports]) => [String(id), exports]);
}

export const stats = () => ({ modules: moduleRegistry.size, hasRequire: !!webpackRequire });

// Discovery aids for DevTools.
export function exposeDebugGlobals() {
  const debug = {
    __slickModuleRegistry: moduleRegistry,
    __slickModuleFactories: moduleFactories,
    allExports,
    getExport,
    getByProps,
    getModuleSource,
    findModuleId,
    getValueSource,
  };
  for (const [name, value] of Object.entries(debug)) {
    try {
      global[name] = value;
    } catch (error) {
      console.error(`[slick] could not expose webpack debug global ${name}:`, error);
    }
  }
}
