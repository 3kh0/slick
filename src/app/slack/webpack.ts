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

/** Collect own export values once per module so multiple matchers don't re-invoke ESM getters. */
function readOwnValues(exports: any): any[] | null {
  if (!exports || typeof exports !== 'object') return null;
  let values: any[] | null = null;
  for (const key in exports) {
    if (!Object.hasOwn(exports, key)) continue;
    try {
      (values ??= []).push(exports[key]);
    } catch {}
  }
  return values;
}

/** Slack exports most things as namespace members, so check each own property too. */
function matchExportOrProps(exports: any, matcher: SimpleMatcher, ownValues?: any[] | null): any {
  try {
    if (matcher(exports)) return exports;
  } catch {}
  if (ownValues !== undefined) {
    if (ownValues) {
      for (let i = 0; i < ownValues.length; i++) {
        try {
          if (matcher(ownValues[i])) return ownValues[i];
        } catch {}
      }
    }
    return undefined;
  }
  if (exports && typeof exports === 'object') {
    for (const key in exports) {
      if (!Object.hasOwn(exports, key)) continue;
      try {
        const value = exports[key];
        if (matcher(value)) return value;
      } catch {}
    }
  }
  return undefined;
}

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

function checkPendingMatchers(exports: any, ownValues: any[] | null) {
  if (pendingMatchers.size === 0) return;
  for (const [, pending] of pendingMatchers) {
    const found = matchExportOrProps(exports, pending.matcher, ownValues);
    if (found !== undefined) pending.resolve(found);
  }
}

const moduleLoadCallbacks: ((exports: any) => void)[] = [];
const exportWatchers: { matcher: SimpleMatcher; fire: (found: any) => void }[] = [];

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
  exportWatchers.push({ matcher, fire });
}

type ModuleExportsPatcher = (exports: any, moduleId: string) => any | undefined;
const moduleExportsPatchers = new Set<ModuleExportsPatcher>();

/** Inspect or replace a module's exports the moment it finishes initializing. */
export function patchModuleExports(patcher: ModuleExportsPatcher): () => void {
  moduleExportsPatchers.add(patcher);
  return () => moduleExportsPatchers.delete(patcher);
}

type ExportFnWrapper = (original: (...args: any[]) => any) => (...args: any[]) => any;
const namedFunctionPatches = new Map<string, Set<ExportFnWrapper>>();
const namedModulePatchers = new Map<string, Set<ModuleExportsPatcher>>();

/**
 * Run a module-level export patcher only when a module exports a function
 * matching one of `names` (by function `.name` or property key), piggybacking
 * on `registerModule`'s single own-property walk instead of scanning all 14k+
 * modules separately.
 */
export function patchModuleByExportName(names: string | readonly string[], patcher: ModuleExportsPatcher): () => void {
  const list = typeof names === 'string' ? [names] : names;
  for (const n of list) {
    let set = namedModulePatchers.get(n);
    if (!set) {
      set = new Set();
      namedModulePatchers.set(n, set);
    }
    set.add(patcher);
  }
  return () => {
    for (const n of list) {
      const set = namedModulePatchers.get(n);
      if (!set) continue;
      set.delete(patcher);
      if (set.size === 0) namedModulePatchers.delete(n);
    }
  };
}

export function patchExportFunction(name: string | readonly string[], wrap: ExportFnWrapper): () => void {
  const names = typeof name === 'string' ? [name] : name;
  for (const n of names) {
    let set = namedFunctionPatches.get(n);
    if (!set) {
      set = new Set();
      namedFunctionPatches.set(n, set);
    }
    set.add(wrap);
  }
  return () => {
    for (const n of names) {
      const set = namedFunctionPatches.get(n);
      if (!set) continue;
      set.delete(wrap);
      if (set.size === 0) namedFunctionPatches.delete(n);
    }
  };
}

// Consumers capture these at module init, so only a boot-time wrapper can reach them.
export const HOOKABLE_EXPORTS = ['canEditMessage', 'canDeleteMessageHelper'] as const;
export type HookableExport = (typeof HOOKABLE_EXPORTS)[number];
export type ExportWrapper = (original: (...args: any[]) => any) => (...args: any[]) => any;

// Each change stores a new array, so a wrapper chain is cached against the array it was built from.
const exportHooks = new Map<string, ExportWrapper[]>();
let exportHooksInstalled = false;

export function installExportHooks(): void {
  if (exportHooksInstalled) return;
  exportHooksInstalled = true;
  for (const hookName of HOOKABLE_EXPORTS) {
    const stop = patchExportFunction(hookName, (original) => {
      stop();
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
  let ownValues: any[] | null | undefined;

  // Single own-property walk shared by patchExportFunction, patchModuleByExportName,
  // pendingMatchers, and exportWatchers so rspack ESM namespace getters are read once.
  let triggeredModulePatchers: Set<ModuleExportsPatcher> | undefined;
  const watcherCount = exportWatchers.length;
  let watchersCheckedInline = false;
  if (
    (namedFunctionPatches.size > 0 || namedModulePatchers.size > 0 || watcherCount > 0) &&
    moduleExports &&
    typeof moduleExports === 'object'
  ) {
    const collectValues = pendingMatchers.size > 0;
    const hasFnPatches = namedFunctionPatches.size > 0;
    const hasModPatches = namedModulePatchers.size > 0;
    watchersCheckedInline = watcherCount > 0;
    let descriptors: PropertyDescriptorMap | undefined;
    let values: any[] | null = null;
    for (let i = 0; i < watcherCount; i++) {
      const watcher = exportWatchers[i];
      try {
        if (watcher.matcher(moduleExports)) watcher.fire(moduleExports);
      } catch {}
    }
    for (const key in moduleExports) {
      if (!Object.hasOwn(moduleExports, key)) continue;
      let value: any;
      try {
        value = moduleExports[key];
      } catch {
        continue;
      }
      const kind = typeof value;
      if (kind === 'function') {
        const fnName = value.name;
        if (hasFnPatches && fnName) {
          const wrappers = namedFunctionPatches.get(fnName);
          if (wrappers?.size) {
            let wrapped = value;
            for (const wrap of wrappers) wrapped = wrap(wrapped);
            descriptors ??= Object.getOwnPropertyDescriptors(moduleExports);
            descriptors[key] = { value: wrapped, enumerable: true, configurable: true, writable: true };
            value = wrapped;
          }
        }
        if (hasModPatches) {
          const patchers = (fnName ? namedModulePatchers.get(fnName) : undefined) ?? namedModulePatchers.get(key);
          if (patchers?.size) {
            triggeredModulePatchers ??= new Set();
            for (const p of patchers) triggeredModulePatchers.add(p);
          }
        }
      } else if (kind === 'object' && value !== null) {
        if (hasModPatches) {
          const ctorName = value.constructor?.name;
          if (ctorName && ctorName !== 'Object') {
            const patchers = namedModulePatchers.get(ctorName);
            if (patchers?.size) {
              triggeredModulePatchers ??= new Set();
              for (const p of patchers) triggeredModulePatchers.add(p);
            }
          }
        }
        if (watcherCount > 0) {
          for (let i = 0; i < watcherCount; i++) {
            const watcher = exportWatchers[i];
            try {
              if (watcher.matcher(value)) watcher.fire(value);
            } catch {}
          }
        }
      }
      if (collectValues) (values ??= []).push(value);
    }
    if (descriptors) {
      moduleExports = Object.create(Object.getPrototypeOf(moduleExports), descriptors);
      module.exports = moduleExports;
      watchersCheckedInline = false;
    }
    if (collectValues) ownValues = values;
  }

  if (triggeredModulePatchers || moduleExportsPatchers.size > 0) {
    const idStr = String(moduleId);
    if (triggeredModulePatchers) {
      for (const patcher of triggeredModulePatchers) {
        try {
          const replaced = patcher(moduleExports, idStr);
          if (replaced !== undefined && replaced !== moduleExports) {
            module.exports = replaced;
            moduleExports = replaced;
            ownValues = undefined;
            watchersCheckedInline = false;
          }
        } catch (error) {
          console.error('[slick] module exports patcher threw:', error);
        }
      }
    }
    for (const patcher of moduleExportsPatchers) {
      try {
        const replaced = patcher(moduleExports, idStr);
        if (replaced !== undefined && replaced !== moduleExports) {
          module.exports = replaced;
          moduleExports = replaced;
          ownValues = undefined;
          watchersCheckedInline = false;
        }
      } catch (error) {
        console.error('[slick] module exports patcher threw:', error);
      }
    }
  }

  moduleRegistry.set(moduleId, moduleExports);

  if (pendingMatchers.size > 0 || (exportWatchers.length > 0 && !watchersCheckedInline)) {
    if (ownValues === undefined) ownValues = readOwnValues(moduleExports);
    if (pendingMatchers.size > 0) checkPendingMatchers(moduleExports, ownValues);
    if (!watchersCheckedInline) {
      for (let i = 0; i < exportWatchers.length; i++) {
        const watcher = exportWatchers[i];
        const found = matchExportOrProps(moduleExports, watcher.matcher, ownValues);
        if (found !== undefined) watcher.fire(found);
      }
    }
  }

  for (let i = 0; i < moduleLoadCallbacks.length; i++) {
    try {
      moduleLoadCallbacks[i](moduleExports);
    } catch (error) {
      console.error('[slick] module load callback threw:', error);
    }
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

function wrapChunk(value: unknown): void {
  if (!Array.isArray(value) || value.length < 2) return;
  const chunk = value as Chunk;
  const [, modules, runtime] = chunk;
  if (modules && typeof modules === 'object') {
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
