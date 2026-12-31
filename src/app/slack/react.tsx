// Slack's React and JSX runtime are wrapped so every element type passes
// through `resolveType` before React sees it; that is how plugins change
// Slack's UI without a MutationObserver. Each type resolves once per set of
// patches (identity-keyed weak caches; host tag strings and React symbols in a plain Map).

import { forEachExport, findModuleId, getExport, getExportOrWait, getValueSource, waitForExport } from './webpack.ts';
import { Store } from '../store.ts';
import { stableComponentName } from './renamedComponents.ts';

const global = globalThis as any;

export type ComponentType<P = any> = React.ComponentType<P> | string;
export type ComponentReplacer<P = any> = (Original: ComponentType<P>) => ComponentType<P>;
type Filter = (exp: any) => boolean;

function isReact(exp: any): exp is typeof import('react') {
  return exp && typeof exp === 'object' && 'createElement' in exp && 'Component' in exp && 'useState' in exp;
}

function isJsxRuntime(exp: any): boolean {
  return !!(exp && typeof exp === 'object' && exp.jsx && exp.jsxs && exp.Fragment);
}

// Slack's displayName on connected/memo components is not a contract;
// anything load-bearing should prefer a filter.

const originalComponentSymbol = Symbol.for('slick.originalComponent');

type OriginalComponentObject = {
  $$typeof: typeof originalComponentSymbol;
  originalComponent: ComponentType;
  displayName: string;
};

function isOriginalComponentObject(value: any): value is OriginalComponentObject {
  return (
    typeof value === 'object' &&
    value !== null &&
    value.$$typeof === originalComponentSymbol &&
    'originalComponent' in value
  );
}

export function getComponentName(component: any): string | null {
  const name = rawComponentName(component);
  return name && stableComponentName(name);
}

function rawComponentName(component: any): string | null {
  if (!component) return null;

  if (typeof component === 'object') {
    if (component.$$typeof === Symbol.for('react.memo')) return getComponentName(component.type);
    if (component.$$typeof === Symbol.for('react.forward_ref')) {
      return component.displayName || component.render?.displayName || component.render?.name || null;
    }
    if (component.$$typeof === originalComponentSymbol) return component.displayName || null;
  }
  if (typeof component === 'function') return component.displayName || component.name || null;

  return null;
}

function getDisplayName(component: ComponentType): string {
  if (typeof component === 'string') return component;
  return getComponentName(component) || 'Component';
}

function componentFilter(name: string, filter?: Filter): Filter {
  return (exp: any) => {
    if (!exp) return false;
    if (filter && !filter(exp)) return false;
    if (getComponentName(exp) === name) return true;
    return exp.$$typeof === Symbol.for('react.memo') && exp.displayName === name;
  };
}

/** Throws if the component's chunk has not loaded yet. */
export function getComponent<P extends {}>(name: string, all?: false, filter?: Filter): React.ComponentType<P>;
export function getComponent<P extends {}>(name: string, all: true, filter?: Filter): React.ComponentType<P>[];
export function getComponent(name: string, all = false, filter?: Filter) {
  const match = componentFilter(name, filter);
  if (all) return getExport(match, true);

  const found = getExport(match);
  if (!found) throw new Error(`[slick] could not find component: ${name}`);
  return found;
}

/** Resolves whenever the component turns up. Use outside of a render. */
export function waitForComponent<P extends {}>(name: string, filter?: Filter): Promise<React.ComponentType<P>> {
  return waitForExport<React.ComponentType<P>>(componentFilter(name, filter));
}

const MISSING_MS = 30_000;

/**
 * Renders the real component once its chunk arrives, nothing until then.
 * Backs the elements registry, so plugins can use `api.elements.Button` before
 * Slack loads that chunk. Lookup is deferred to first render so unused entries
 * cost nothing.
 */
export function lazyComponent<P extends {}>(
  names: string | readonly string[],
  filter?: Filter,
  { eager = false }: { eager?: boolean } = {},
): React.ComponentType<P> {
  const matchers = (typeof names === 'string' ? [names] : names).map((name) => componentFilter(name, filter));
  const match: Filter = (exp) => matchers.some((matches) => matches(exp));
  const name = typeof names === 'string' ? names : names[0];
  const component = new Store<React.ComponentType<P> | undefined>(undefined);
  let looked = false;

  const look = () => {
    if (looked) return;
    looked = true;

    const result = getExportOrWait<React.ComponentType<P>>(match);
    if (result.found) {
      resolve(result.value);
      return;
    }
    void result.promise.then(resolve);
    setTimeout(() => {
      if (component.get()) return;
      console.error(`[slick] "${name}" is unavailable`);
      const MissingComponent = () => (
        <span title={`Slick could not find Slack's ${name} component`}>{name} unavailable</span>
      );
      MissingComponent.displayName = `Missing(${name})`;
      component.set(MissingComponent as React.ComponentType<P>);
    }, MISSING_MS);
  };

  // Slack tags some components (`_isSlackMenuItem`), and a Menu only treats tagged children as rows.
  const resolve = (value: React.ComponentType<P>) => {
    for (const key of Object.keys(value)) if (key.startsWith('_is')) (LazyComponent as any)[key] = (value as any)[key];
    component.set(value);
  };

  function LazyComponent(props: P) {
    // Looking synchronously here keeps an already-loaded component from
    // flashing in a tick later.
    look();
    const Component = component.use();
    return Component ? <Component {...props} /> : null;
  }
  LazyComponent.displayName = `Lazy(${name})`;
  if (eager) look();
  return LazyComponent;
}

// Many components are never exported and `connect` keeps no link to the
// wrapped one, so record what resolveType actually sees.
const renderedComponents = new Map<string, ComponentType>();
const renderedWaiters = new Map<string, Set<(component: ComponentType) => void>>();

function rememberRendered(type: any, name: string | null) {
  if (!name || renderedComponents.has(name)) return;
  renderedComponents.set(name, type);

  const waiters = renderedWaiters.get(name);
  if (!waiters) return;
  renderedWaiters.delete(name);
  for (const resolve of waiters) resolve(type);
}

/** Knows only what has actually rendered. Prefer getComponent where possible. */
export function getRenderedComponent(name: string): ComponentType | undefined {
  return renderedComponents.get(name);
}

export function waitForRenderedComponent(name: string): Promise<ComponentType> {
  const seen = renderedComponents.get(name);
  if (seen) return Promise.resolve(seen);

  return new Promise((resolve) => {
    let waiters = renderedWaiters.get(name);
    if (!waiters) {
      waiters = new Set();
      renderedWaiters.set(name, waiters);
    }
    waiters.add(resolve);
  });
}

function unwrapComponentLayers(component: any): any[] {
  const layers: any[] = [];
  let current = component;
  while (current && layers.length < 10) {
    layers.push(current);
    if (isOriginalComponentObject(current)) current = current.originalComponent;
    else if (typeof current === 'object' && current.$$typeof === Symbol.for('react.memo')) current = current.type;
    else if (typeof current === 'object' && current.$$typeof === Symbol.for('react.forward_ref'))
      current = current.render;
    else break;
  }
  return layers;
}

export function getComponentSource(component: ComponentType): string {
  if (typeof component === 'string') throw new Error(`[slick] "${component}" is a host element, not a component`);
  for (const layer of unwrapComponentLayers(component)) {
    if (findModuleId(layer) !== undefined) return getValueSource(layer);
  }
  const innermost = unwrapComponentLayers(component).pop();
  if (typeof innermost === 'function') return innermost.toString();
  throw new Error('[slick] could not find source for component', { cause: component });
}

export function getFiberFromNode(node: Element): any | null {
  const key = Object.keys(node).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
  return key ? (node as any)[key] : null;
}

function getRootFiber(): any | null {
  const container = document.querySelector('.p-client_container');
  if (!container) return null;
  const key = Object.keys(container).find((k) => k.startsWith('__reactContainer$'));
  return key ? (container as any)[key] : null;
}

/**
 * Poisoning memoized props makes a mounted subtree re-run when React next
 * visits it; `rerenderParents` schedules that visit for changed patches.
 * Batched to one walk per microtask; iterative because recursing down
 * `sibling` can overflow the stack on a long channel.
 */
let dirtyQueued = false;
// Patches added or removed since the last walk; their mounted instances still render the old type.
const changedMatchers = new Set<ComponentMatcher>();

function dirtyMemoizationCache() {
  if (dirtyQueued) return;
  dirtyQueued = true;
  queueMicrotask(() => {
    dirtyQueued = false;
    const changed = [...changedMatchers];
    changedMatchers.clear();
    const container = getRootFiber();
    // The container keeps the HostRoot it was created with; React may since be rendering its alternate.
    const root = container?.stateNode?.current ?? container;
    if (!root) return;

    const stale: any[] = [];
    const matched = new Map<unknown, boolean>();
    const stack: any[] = [root];
    while (stack.length) {
      const node = stack.pop();
      if (node.memoizedProps && typeof node.memoizedProps === 'object') {
        node.memoizedProps = { ...node.memoizedProps, __slickPoison: 1 };
      }
      if (changed.length && isStale(node, changed, matched)) stale.push(node);
      if (node.sibling) stack.push(node.sibling);
      if (node.child) stack.push(node.child);
    }
    rerenderParents(stale);
  });
}

/** The outermost fiber Slack created for a component whose patches changed. */
function isStale(fiber: any, changed: ComponentMatcher[], matched: Map<unknown, boolean>): boolean {
  const type = fiber.elementType;
  if (!type || (typeof type !== 'function' && typeof type !== 'object')) return false;
  const source = replacementSources.get(type) ?? type;
  let matches = matched.get(source);
  if (matches === undefined) {
    matches = changed.some((matcher) => safeMatch(matcher, source));
    matched.set(source, matches);
  }
  if (!matches) return false;
  // A replacement renders the original inside itself; only the replacement's parent can swap it.
  for (let parent = fiber.return, depth = 0; parent && depth < 20; parent = parent.return, depth++) {
    if (replacementSources.get(parent.elementType) === source) return false;
  }
  return true;
}

function safeMatch(matches: ComponentMatcher, type: any): boolean {
  try {
    return matches(type);
  } catch {
    return false;
  }
}

const MEMO_CACHE_SENTINEL = Symbol.for('react.memo_cache_sentinel');

function memoSlots(fiber: any): any[][] {
  const slots: any[][] = [];
  for (const node of [fiber, fiber?.alternate]) {
    const data = node?.updateQueue?.memoCache?.data;
    if (Array.isArray(data)) for (const entry of data) if (Array.isArray(entry)) slots.push(entry);
  }
  return slots;
}

// Slack nests cached elements in other elements' props (`huddles={<div>{[<HuddleWorkspace />]}</div>}`).
const MAX_CACHED_ELEMENT_DEPTH = 8;

function holdsElement(value: any, type: unknown, depth: number): boolean {
  if (!value || typeof value !== 'object' || depth > MAX_CACHED_ELEMENT_DEPTH) return false;
  if (Array.isArray(value)) return value.some((item) => holdsElement(item, type, depth + 1));
  if (!value.$$typeof) return false;
  if (value.type === type) return true;
  const props = value.props;
  if (!props || typeof props !== 'object') return false;
  for (const key in props) if (holdsElement(props[key], type, depth + 1)) return true;
  return false;
}

function cachesElementOf(fiber: any, type: unknown): boolean {
  return memoSlots(fiber).some((slots) => slots.some((value) => holdsElement(value, type, 0)));
}

/** The element's creator; React Compiler caches elements, so its cache must be cleared to resolve the new type. */
function staleOwner(fiber: any): any {
  for (let parent = fiber.return, depth = 0; parent && depth < 50; parent = parent.return, depth++) {
    if (cachesElementOf(parent, fiber.elementType)) {
      for (const slots of memoSlots(parent)) slots.fill(MEMO_CACHE_SENTINEL);
      return parent;
    }
  }
  return fiber;
}

/** Function components can't be updated from outside; the nearest class above the owner can, and poison carries it down. */
function rerenderParents(stale: any[]): void {
  const instances = new Set<any>();
  for (const fiber of stale) {
    for (let parent = staleOwner(fiber).return; parent; parent = parent.return) {
      if (parent.tag === 1 && typeof parent.stateNode?.forceUpdate === 'function') {
        instances.add(parent.stateNode);
        break;
      }
    }
  }
  for (const instance of instances) {
    try {
      instance.forceUpdate();
    } catch (error) {
      console.error('[slick] could not re-render a patched component:', error);
    }
  }
}

type ComponentMatcher = (component: ComponentType, name?: string | null) => boolean;
type Patch = { matches: ComponentMatcher; replacer: ComponentReplacer; name?: string };
const replacements = new Set<Patch>();
let patchIndex: { names: Set<string>; general: Patch[] } | undefined;

function candidates(name: string | null) {
  if (!patchIndex) {
    const names = new Set<string>();
    const general: Patch[] = [];
    for (const patch of replacements) {
      if (patch.name === undefined) general.push(patch);
      else names.add(patch.name);
    }
    patchIndex = { names, general };
  }
  // A named hit still needs all matching patches in registration order.
  return name !== null && patchIndex.names.has(name) ? replacements : patchIndex.general;
}

// Each replacement Slick rendered, mapped back to the component it stands in for.
const replacementSources = new WeakMap<object, ComponentType>();

// Unchanged identities resolve to themselves, so both hits and misses need
// only one weak lookup on subsequent renders.
let resolved = new WeakMap<object, ComponentType>();
// Host elements and React symbols (Fragment, Suspense) recur throughout renders.
// Cache both so each type only runs the matchers once per patch set.
let resolvedPrimitives = new Map<string | symbol, any>();

function invalidateCaches() {
  patchIndex = undefined;
  resolved = new WeakMap<object, ComponentType>();
  resolvedPrimitives = new Map<string | symbol, any>();
}

// Replacements can outlive individual component identities (for example inline
// components recreated during rendering). Keep those keys weak so enabling a
// patch does not retain every component it has ever wrapped. Host tags and
// React's registered symbols use a separate, small primitive cache.
class ComponentCache<T> {
  private objects = new WeakMap<object, T>();
  private primitives = new Map<ComponentType, T>();

  private cache(component: ComponentType) {
    return component !== null && (typeof component === 'object' || typeof component === 'function')
      ? this.objects
      : this.primitives;
  }

  get(component: ComponentType): T | undefined {
    return this.cache(component).get(component as any);
  }

  set(component: ComponentType, value: T): void {
    this.cache(component).set(component as any, value);
  }
}

const originalObjectCache = new ComponentCache<OriginalComponentObject>();

function getOriginalComponentObject(component: ComponentType): OriginalComponentObject {
  const cached = originalObjectCache.get(component);
  if (cached) return cached;

  const object: OriginalComponentObject = {
    $$typeof: originalComponentSymbol,
    originalComponent: component,
    displayName: getDisplayName(component),
  };
  originalObjectCache.set(component, object);
  return object;
}

const notHoisted = new Set([
  'length',
  'name',
  'prototype',
  'caller',
  'callee',
  'arguments',
  'displayName',
  'defaultProps',
  'propTypes',
  'contextType',
  'contextTypes',
  'childContextTypes',
  'getDerivedStateFromProps',
  'getDerivedStateFromError',
  '$$typeof',
  'type',
  'render',
  'compare',
]);

/** Slack reads statics off its components, so a replacement has to carry them. */
function hoistStatics(replaced: any, original: any): void {
  const holds = (value: any) => value && (typeof value === 'function' || typeof value === 'object');
  if (!holds(replaced) || !holds(original)) return;

  for (const key of Object.getOwnPropertyNames(original)) {
    if (notHoisted.has(key) || Object.hasOwn(replaced, key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(original, key);
    if (!descriptor) continue;
    try {
      Object.defineProperty(replaced, key, descriptor);
    } catch {}
  }
}

const replacerResults = new WeakMap<ComponentReplacer, ComponentCache<ComponentType>>();

function applyReplacer<P = any>(replacer: ComponentReplacer<P>, original: ComponentType<P>): ComponentType<P> {
  let cache = replacerResults.get(replacer);
  if (!cache) {
    cache = new ComponentCache();
    replacerResults.set(replacer, cache);
  }
  const hit = cache.get(original);
  if (hit) return hit as ComponentType<P>;

  const replaced = replacer(original);
  if (typeof replaced === 'function' && !('displayName' in replaced)) {
    replaced.displayName = `Patched(${getDisplayName(original)})`;
  }
  cache.set(original, replaced);
  return replaced;
}

function resolveType(type: any, props: any): any {
  // `__original` lets a replacement render its wrapped component once.
  if (props?.__original) {
    delete props.__original;
    return type;
  }
  if (typeof type === 'string' || typeof type === 'symbol') {
    const cached = resolvedPrimitives.get(type);
    if (cached !== undefined) return cached;
    const result = resolveUncached(type);
    resolvedPrimitives.set(type, result);
    return result;
  }
  if (type !== null && (typeof type === 'object' || typeof type === 'function')) {
    const cached = resolved.get(type);
    if (cached !== undefined) return cached;
    if (isOriginalComponentObject(type)) return type.originalComponent;
    const name = getComponentName(type);
    rememberRendered(type, name);
    const result = resolveUncached(type, name);
    resolved.set(type, result);
    return result;
  }
  return resolveUncached(type);
}

function resolveUncached(type: any, name: string | null = null): any {
  let matched: Patch[] | undefined;
  for (const patch of candidates(name)) {
    try {
      if (patch.matches(type, name)) (matched ??= []).push(patch);
    } catch {}
  }
  if (!matched) return type;

  // Start from the marker object so several plugins can stack on one component.
  const original = getOriginalComponentObject(type) as unknown as ComponentType;
  let replaced = original;
  for (const patch of matched) {
    const { replacer } = patch;
    try {
      replaced = applyReplacer(replacer, replaced);
    } catch (error) {
      replacements.delete(patch);
      invalidateCaches();
      console.error(`[slick] component patch for "${getDisplayName(type)}" threw and was disabled:`, replacer, error);
    }
  }
  if (replaced === original) return type;
  hoistStatics(replaced, type);
  if (replaced && (typeof replaced === 'function' || typeof replaced === 'object'))
    replacementSources.set(replaced as object, type);
  return replaced;
}

export type PatchMatcher<P = any> = string | { displayName?: string; filter?: Filter; component?: ComponentType<P> };

/** Replace a component wherever Slack renders it. Returns a disposer. */
export function patchComponent<P = object>(matcher: PatchMatcher<P>, replacement: ComponentReplacer<P>): () => void {
  const displayName = typeof matcher === 'string' ? matcher : matcher.displayName;
  const filter = typeof matcher === 'string' ? undefined : matcher.filter;
  const component = typeof matcher === 'string' ? undefined : matcher.component;

  const matches: ComponentMatcher = (candidate, name) => {
    if (component && candidate === component) return true;
    if (displayName === undefined && !filter) return false;
    if (displayName !== undefined && (name === undefined ? getComponentName(candidate) : name) !== displayName)
      return false;
    if (filter && !filter(candidate)) return false;
    return true;
  };

  const patch = { matches, replacer: replacement as ComponentReplacer, name: component ? undefined : displayName };
  replacements.add(patch);
  changedMatchers.add(matches);
  invalidateCaches();
  dirtyMemoizationCache();

  return () => {
    replacements.delete(patch);
    changedMatchers.add(matches);
    invalidateCaches();
    dirtyMemoizationCache();
  };
}

// forEachExport, not a single wait: Slack can load more than one copy of
// React / the JSX runtime and each needs wrapping.

// Slack also re-exports one runtime through distinct namespace objects. A
// second wrapper would resolve an original-component marker twice and patch
// it again, making the replacement recursively render itself.
const renderWrappers = new WeakSet<object>();

function wrapRender<F extends (type: any, props: any, ...rest: any[]) => any>(render: F): F {
  if (renderWrappers.has(render)) return render;
  const wrapped = function (this: unknown, type: any, props: any, ...rest: any[]) {
    return render.call(this, resolveType(type, props), props, ...rest);
  } as F;
  renderWrappers.add(wrapped);
  return wrapped;
}

export const reactReady: Promise<typeof import('react')> = new Promise((resolve) => {
  forEachExport(isReact, (React) => {
    React.createElement = wrapRender(React.createElement);
    // Plugins compile JSX against Slack's own React; they never bundle one.
    global.React = React;
    resolve(React);
  });
});

export const jsxRuntimeReady: Promise<void> = new Promise((resolve) => {
  forEachExport(isJsxRuntime, (runtime) => {
    runtime.jsx = wrapRender(runtime.jsx);
    runtime.jsxs = wrapRender(runtime.jsxs);
    resolve();
  });
});

/** Resolves once both runtimes are wrapped and patchComponent is safe to use. */
export const patchingReady = (async () => {
  await reactReady;
  await jsxRuntimeReady;
})();

export function exposeDebugGlobals() {
  const debug = {
    getComponent,
    waitForComponent,
    getRenderedComponent,
    waitForRenderedComponent,
    getComponentSource,
    getFiberFromNode,
    patchComponent,
    __slickRenderedComponents: renderedComponents,
  };
  for (const [name, value] of Object.entries(debug)) {
    try {
      global[name] = value;
    } catch (error) {
      console.error(`[slick] could not expose React debug global ${name}:`, error);
    }
  }
}
