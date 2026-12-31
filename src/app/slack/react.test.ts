import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents:
      "export { elementsReady } from './src/app/api/elements.ts'; export * as webpack from './src/app/slack/webpack.ts'; export * as react from './src/app/slack/react.tsx';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'iife',
  globalName: 'Patching',
});

function fixture(container: object | null = null) {
  const errors: unknown[][] = [];
  const timers: (() => void)[] = [];
  const context = createContext({
    console: { ...console, error: (...args: unknown[]) => errors.push(args) },
    EventTarget,
    Event,
    setTimeout: (callback: () => void) => timers.push(callback),
    queueMicrotask,
    document: { querySelector: () => container },
  });
  runInContext(bundle.outputFiles[0]!.text, context);
  const { react, webpack } = context.Patching;
  webpack.installWebpackHooks();
  const core = {
    createElement(type: unknown, props: unknown, ...children: unknown[]) {
      return { type, props, children };
    },
    jsx(type: any, props: unknown, key?: unknown) {
      return { type, props, key };
    },
    jsxs(type: any, props: unknown, key?: unknown) {
      return { type, props, key };
    },
    Component() {},
    useState() {},
    useSyncExternalStore(_subscribe: unknown, read: () => unknown) {
      return read();
    },
    Fragment: Symbol.for('react.fragment'),
  };
  context.rspackChunkGantryV2.push([
    [1],
    {
      runtime(module: any) {
        module.exports = core;
      },
    },
  ]);
  const module = { exports: {} };
  context.rspackChunkGantryV2[0][1].runtime(module, module.exports, () => ({}));
  return {
    react,
    elementsReady: context.Patching.elementsReady,
    core,
    errors,
    timers,
    load(value: unknown) {
      const queue = context.rspackChunkGantryV2;
      const id = queue.length;
      queue.push([[id], { [id]: (loadedModule: any) => (loadedModule.exports = value) }]);
      const lateModule = { exports: {} };
      queue.at(-1)[1][id](lateModule, lateModule.exports, () => ({}));
    },
  };
}

test('name matchers share one lookup per resolution and recheck after invalidation', () => {
  const { react, core } = fixture();
  let reads = 0;
  let name = 'Before';
  function Target() {}
  Object.defineProperty(Target, 'displayName', {
    get() {
      reads++;
      return name;
    },
  });
  const Replacement = () => null;
  react.patchComponent('Other', () => Replacement);
  react.patchComponent('After', () => Replacement);
  const remove = react.patchComponent('Unrelated', () => Replacement);
  const memo = { $$typeof: Symbol.for('react.memo'), type: Target };
  assert.equal(core.jsx(memo, {}).type, memo);
  assert.equal(reads, 1);
  name = 'After';
  remove();
  assert.equal(core.jsx(memo, {}).type, Replacement);
});

test('named, filtered and exact component patches keep registration order', () => {
  const { react, core } = fixture();
  function Target() {}
  function Other() {}
  const calls: string[] = [];
  const patch = (label: string) => () => {
    calls.push(label);
    return () => null;
  };
  react.patchComponent({ filter: (type: unknown) => type === Target }, patch('filter'));
  const remove = react.patchComponent('Target', patch('named'));
  react.patchComponent({ component: Target, displayName: 'Other' }, patch('exact'));
  core.jsx(Target, {});
  assert.deepEqual(calls.splice(0), ['filter', 'named', 'exact']);
  remove();
  core.jsx(Target, {});
  assert.deepEqual(calls.splice(0), ['exact']);
  core.jsx(Other, {});
  assert.deepEqual(calls, ['exact']);
});

test('component identities run matchers once and remain discoverable across cache invalidation', async () => {
  const { react, core } = fixture();
  function Unpatched() {}
  function Patched() {}
  const Memo = { $$typeof: Symbol.for('react.memo'), type: function Memoized() {} };
  const Forward = { $$typeof: Symbol.for('react.forward_ref'), render: function Forwarded() {} };
  const calls = new Map<unknown, number>();
  const waiting = react.waitForRenderedComponent('Patched');
  const Replacement = () => null;
  const remove = react.patchComponent(
    {
      filter(type: unknown) {
        calls.set(type, (calls.get(type) ?? 0) + 1);
        return type === Patched;
      },
    },
    () => Replacement,
  );

  for (let i = 0; i < 20; i++) {
    assert.equal(core.jsx(Unpatched, {}).type, Unpatched);
    assert.equal(core.jsx(Patched, {}).type, Replacement);
    assert.equal(core.jsx(Memo, {}).type, Memo);
    assert.equal(core.jsx(Forward, {}).type, Forward);
  }
  assert.equal(await waiting, Patched);
  assert.equal(react.getRenderedComponent('Unpatched'), Unpatched);
  assert.equal(react.getRenderedComponent('Memoized'), Memo);
  assert.equal(react.getRenderedComponent('Forwarded'), Forward);
  for (const type of [Unpatched, Patched, Memo, Forward]) assert.equal(calls.get(type), 1);

  const removeUnrelated = react.patchComponent('Other', () => () => null);
  assert.equal(core.jsx(Unpatched, {}).type, Unpatched);
  assert.equal(core.jsx(Patched, {}).type, Replacement);
  assert.equal(calls.get(Unpatched), 2);
  assert.equal(calls.get(Patched), 2);
  remove();
  assert.equal(core.jsx(Patched, {}).type, Patched);
  removeUnrelated();
});

test('mounted components re-render when a patch for them is added or removed', async () => {
  function Target() {}
  function Unrelated() {}
  let updates = 0;
  const boundary = { tag: 1, stateNode: { forceUpdate: () => updates++ } } as any;
  const parent = { tag: 0, elementType: function Parent() {}, return: boundary } as any;
  const target = { tag: 0, elementType: Target, return: parent } as any;
  const other = { tag: 0, elementType: Unrelated, return: parent } as any;
  boundary.child = parent;
  parent.child = target;
  target.sibling = other;
  const hostRoot = { tag: 3, child: boundary } as any;
  hostRoot.stateNode = { current: hostRoot };
  const { react, core } = fixture({ __reactContainer$test: hostRoot });
  const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

  const remove = react.patchComponent('Target', (Original: unknown) => (props: unknown) => core.jsx(Original, props));
  await settle();
  assert.equal(updates, 1);

  // Once Slack renders the replacement, the original inside it is not stale.
  target.elementType = core.jsx(Target, {}).type;
  const inner = { tag: 0, elementType: Target, return: target } as any;
  target.child = inner;
  react.patchComponent('Unrelated', () => () => null);
  await settle();
  assert.equal(updates, 2);

  remove();
  await settle();
  assert.equal(updates, 3);
});

test('a compiler-memoized owner drops its cached element so it renders the new patch', async () => {
  function Target() {}
  let updates = 0;
  const outerBoundary = { tag: 1, stateNode: { forceUpdate: () => updates++ } } as any;
  const owner = { tag: 0, elementType: function Owner() {}, return: outerBoundary } as any;
  // A class between the owner and the target would re-render with the cached element.
  const innerBoundary = {
    tag: 1,
    stateNode: { forceUpdate: () => assert.fail('wrong boundary') },
    return: owner,
  } as any;
  const target = { tag: 0, elementType: Target, return: innerBoundary } as any;
  const cached = { $$typeof: Symbol.for('react.transitional.element'), type: Target, props: {} };
  const slots = [cached, 'kept'];
  owner.updateQueue = { memoCache: { data: [slots], index: 0 } };
  outerBoundary.child = owner;
  owner.child = innerBoundary;
  innerBoundary.child = target;
  const hostRoot = { tag: 3, child: outerBoundary } as any;
  hostRoot.stateNode = { current: hostRoot };
  const { react } = fixture({ __reactContainer$test: hostRoot });

  react.patchComponent('Target', () => () => null);
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  assert.equal(updates, 1);
  assert.deepEqual(slots, [Symbol.for('react.memo_cache_sentinel'), Symbol.for('react.memo_cache_sentinel')]);
});

test('an owner that caches the element deep inside other elements still drops it', async () => {
  function Target() {}
  let updates = 0;
  const element = (type: unknown, props: object) => ({
    $$typeof: Symbol.for('react.transitional.element'),
    type,
    props,
  });
  const outerBoundary = { tag: 1, stateNode: { forceUpdate: () => updates++ } } as any;
  const owner = { tag: 0, elementType: function Owner() {}, return: outerBoundary } as any;
  const target = { tag: 0, elementType: Target, return: owner } as any;
  const cached = element('div', {
    huddles: element('section', { children: element('div', { children: [element(Target, {}), 'text'] }) }),
  });
  const slots = [cached];
  owner.updateQueue = { memoCache: { data: [slots], index: 0 } };
  outerBoundary.child = owner;
  owner.child = target;
  const hostRoot = { tag: 3, child: outerBoundary } as any;
  hostRoot.stateNode = { current: hostRoot };
  const { react } = fixture({ __reactContainer$test: hostRoot });

  react.patchComponent('Target', () => () => null);
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  assert.equal(updates, 1);
  assert.deepEqual(slots, [Symbol.for('react.memo_cache_sentinel')]);
});

test('stacked replacements retain identity, original bypass and component statics while patches change', () => {
  const { react, core } = fixture();
  function Target() {}
  Target.slackMetadata = { kind: 'message' };
  let firstCalls = 0;
  let secondCalls = 0;
  const removeFirst = react.patchComponent('Target', (Original: unknown) => {
    firstCalls++;
    return (props: unknown) => core.jsx(Original, props);
  });
  const removeSecond = react.patchComponent('Target', (Original: unknown) => {
    secondCalls++;
    return (props: unknown) => core.jsx(Original, props);
  });
  const props = { id: 'message' };
  const outer = core.jsx(Target, props).type;
  const inner = outer(props).type;
  assert.equal(inner(props).type, Target);
  assert.equal(outer.slackMetadata, Target.slackMetadata);

  const removeUnrelated = react.patchComponent('Other', () => () => null);
  assert.equal(core.jsx(Target, props).type, outer);
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);
  removeUnrelated();
  assert.equal(core.jsx(Target, props).type, outer);

  const bypass = { __original: true, id: 'original' };
  assert.equal(core.jsx(Target, bypass).type, Target);
  assert.equal(Object.hasOwn(bypass, '__original'), false);
  assert.equal(core.jsx(Target, props).type, outer);

  removeSecond();
  assert.equal(core.jsx(Target, props).type, inner);
  assert.equal(firstCalls, 1);
  removeFirst();
  assert.equal(core.jsx(Target, props).type, Target);
});

test('primitive replacement caches preserve host tags and React symbols through invalidation', () => {
  const { react, core } = fixture();
  for (const type of ['span', core.Fragment]) {
    let calls = 0;
    const remove = react.patchComponent({ filter: (candidate: unknown) => candidate === type }, (Original: any) => {
      calls++;
      return (props: unknown) => core.jsx(Original, props);
    });
    const replacement = core.jsx(type, {}).type;
    assert.notEqual(replacement, type);
    assert.equal(replacement({}).type, type);
    const removeUnrelated = react.patchComponent('Other', () => () => null);
    assert.equal(core.jsx(type, {}).type, replacement);
    assert.equal(calls, 1);
    removeUnrelated();
    remove();
    assert.equal(core.jsx(type, {}).type, type);
  }
});

test('a failed replacer is disabled without breaking surviving replacements or their caches', () => {
  const { react, core, errors } = fixture();
  function Target() {}
  let failures = 0;
  const Replacement = () => null;
  const removeFailing = react.patchComponent('Target', () => {
    failures++;
    throw new Error('patch failed');
  });
  const removeWorking = react.patchComponent('Target', () => Replacement);
  for (let i = 0; i < 10; i++) assert.equal(core.jsx(Target, {}).type, Replacement);
  assert.equal(failures, 1);
  assert.equal(errors.length, 1);
  const removeUnrelated = react.patchComponent('Other', () => () => null);
  assert.equal(core.jsx(Target, {}).type, Replacement);
  assert.equal(failures, 1);
  removeUnrelated();
  removeWorking();
  removeFailing();
  assert.equal(core.jsx(Target, {}).type, Target);
});

test('invalid element types reach React for its own diagnostics', () => {
  const { core } = fixture();
  for (const type of [null, undefined, false, 42]) assert.equal(core.jsx(type, {}).type, type);
});

test('lazy components scan missing exports once while keeping loaded components synchronous', async () => {
  const { react, load, timers, errors } = fixture();
  let reads = 0;
  load({
    get unrelated() {
      reads++;
      return function OtherComponent() {};
    },
  });
  reads = 0;
  const Lazy = react.lazyComponent('DeferredComponent');
  assert.equal(Lazy({ label: 'waiting' }), null);
  assert.equal(reads, 1);
  assert.equal(Lazy({ label: 'still waiting' }), null);
  assert.equal(reads, 1, 'later renders do not repeat discovery');
  function DeferredComponent() {}
  load({ DeferredComponent });
  await Promise.resolve();
  assert.equal(Lazy({ label: 'ready' }).type, DeferredComponent);
  for (const timer of timers) timer();
  assert.equal(errors.length, 0);

  const AlreadyLoaded = react.lazyComponent('DeferredComponent');
  assert.equal(AlreadyLoaded({ label: 'first render' }).type, DeferredComponent);
});

test('menu rows discover their markers once on access without scanning at startup', async () => {
  const { elementsReady, load } = fixture();
  let reads = 0;
  load({
    get unrelated() {
      reads++;
      return null;
    },
    MenuItem: Object.assign(function MenuItem() {}, { _isSlackMenuItem: true }),
    MenuItemHeaderComponent: Object.assign(function MenuItemHeaderComponent() {}, { _isSlackMenuItemHeader: true }),
    MenuSeparatorComponent: Object.assign(function MenuSeparatorComponent() {}, { _isSlackMenuSeparator: true }),
  });
  reads = 0;
  const elements = await elementsReady;
  assert.equal(reads, 0);
  for (const name of ['MenuItem', 'MenuItemHeader', 'MenuSeparator']) {
    reads = 0;
    const row = elements[name];
    assert.equal(row['_isSlack' + name], true);
    assert.equal(elements[name], row);
    assert.equal(reads, 1);
  }
});

test("eager lazy components resolve before rendering and carry Slack's component tags", async () => {
  const { react, load } = fixture();
  let reads = 0;
  load({
    get unrelated() {
      reads++;
      return function OtherComponent() {};
    },
  });
  reads = 0;
  const Lazy = react.lazyComponent('TaggedItem', undefined, { eager: true });
  assert.equal(reads, 1, 'an eager component looks before its first render');
  function TaggedItem() {}
  Object.assign(TaggedItem, { _isSlackMenuItem: true, other: true });
  load({ TaggedItem });
  await Promise.resolve();
  assert.equal(Lazy._isSlackMenuItem, true);
  assert.equal(Lazy.other, undefined);
  assert.equal(Lazy({}).type, TaggedItem);
});

test('lazy components take the first of several names Slack has shipped', async () => {
  const { react, load } = fixture();
  const Lazy = react.lazyComponent(['NewName', 'OldName']);
  assert.equal(Lazy({}), null);
  function OldName() {}
  load({ OldName });
  await Promise.resolve();
  assert.equal(Lazy({}).type, OldName);
  assert.equal(Lazy.displayName, 'Lazy(NewName)');
});

test('lazy components recover when their module arrives after the missing-component timeout', async () => {
  const { react, load, timers, errors } = fixture();
  const Lazy = react.lazyComponent('LateComponent');
  assert.equal(Lazy({}), null);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.equal(Lazy({}).type.displayName, 'Missing(LateComponent)');
  assert.equal(errors.length, 1);

  function LateComponent() {}
  load({ LateComponent });
  await Promise.resolve();
  assert.equal(Lazy({}).type, LateComponent);
  assert.equal(errors.length, 1);
});

test('renamed Slack components still match their old name, memoized or not', () => {
  const { react, core } = fixture();
  function MenuFromTemplateInner() {}
  const memo = { $$typeof: Symbol.for('react.memo'), type: MenuFromTemplateInner, compare: null };
  const remove = react.patchComponent('MenuFromTemplate', () => () => null);
  assert.notEqual(core.jsx(MenuFromTemplateInner, {}).type, MenuFromTemplateInner);
  assert.notEqual(core.jsx(memo, {}).type, memo);
  assert.equal(react.getComponentName(memo), 'MenuFromTemplate');
  assert.equal(
    react.getComponentName(function constructor() {}),
    'constructor',
  );
  remove();
  assert.equal(core.jsx(MenuFromTemplateInner, {}).type, MenuFromTemplateInner);
});

test('a renamed component wrapped by connect still matches its old name', () => {
  const { react } = fixture();
  const connected = { $$typeof: Symbol.for('react.memo'), displayName: 'Connect(BaseEmojiMenuTrigger)' };
  const named = Object.assign(() => null, { displayName: connected.displayName });
  assert.equal(react.getComponentName({ ...connected, type: named }), 'Connect(EmojiMenuTrigger)');
  assert.equal(react.getComponentName(named), 'Connect(EmojiMenuTrigger)');
  const other = Object.assign(() => null, { displayName: 'Connect(BaseModalContainer)' });
  assert.equal(react.getComponentName(other), 'Connect(BaseModalContainer)');
});
