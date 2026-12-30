import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: [new URL('./webpack.ts', import.meta.url).pathname],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Webpack',
});

function fixture(exports: unknown[]) {
  const context = createContext({ console });
  runInContext(bundle.outputFiles[0].text, context);
  const api = context.Webpack;
  api.installWebpackHooks();
  const queue = context.webpackChunkwebapp;
  queue.push([
    [1],
    Object.fromEntries(
      exports.map((value, i) => [
        i,
        (module: any) => {
          module.exports = value;
        },
      ]),
    ),
  ]);
  for (const factory of Object.values(queue[0][1]) as any[]) {
    const module = { exports: {} };
    factory(module, module.exports, () => ({}));
  }
  return {
    ...api,
    load(value: unknown, id = 'late') {
      queue.push([[id], { [id]: (module: any) => (module.exports = value) }]);
      const module = { exports: {} };
      queue.at(-1)[1][id](module, module.exports, () => ({}));
    },
  };
}

test('single export lookups return a matching namespace without reading its getters', () => {
  let reads = 0;
  const namespace = {
    get member() {
      reads++;
      return {};
    },
  };
  const api = fixture([namespace]);
  assert.equal(
    api.getExport((value: unknown) => value === namespace),
    namespace,
  );
  assert.equal(reads, 0);
});

test('primitive exports remain whole values while function members stay discoverable', () => {
  const member = {};
  const fn = Object.assign(() => {}, { member });
  const primitives = ['asset-url', 42, false, Symbol('export'), 1n, null, undefined];
  const api = fixture([...primitives, fn]);
  for (const primitive of primitives) {
    assert.deepEqual([...api.getExport((value: unknown) => value === primitive, true)], [primitive]);
  }
  assert.equal(
    api.getExport((value: unknown) => value === 'a'),
    undefined,
  );
  assert.deepEqual([...api.getExport((value: unknown) => typeof value === 'string', true)], ['asset-url']);
  assert.equal(
    api.getExport((value: unknown) => value === member),
    member,
  );
});

test('discovery handles throwing getters and predicates, function properties and shared exports', () => {
  const found = { target: true };
  let reads = 0;
  const namespace = Object.create({ inherited: { target: true } });
  Object.defineProperties(namespace, {
    bad: {
      enumerable: true,
      get() {
        throw new Error('not ready');
      },
    },
    good: {
      enumerable: true,
      get() {
        reads++;
        return found;
      },
    },
    duplicate: { enumerable: true, value: found },
  });
  const fn = Object.assign(() => {}, { extra: found });
  const api = fixture([null, namespace, fn]);
  const predicate = (value: any) => {
    if (!value) throw new Error('not an object');
    return value.target === true;
  };
  assert.equal(api.getExport(predicate), found);
  assert.equal(reads, 1);
  const all = api.getExport(predicate, true);
  assert.equal(all.length, 1);
  assert.equal(all[0], found);
  assert.equal(reads, 2);
  assert.equal(
    api.getExport((value: unknown) => value === fn),
    fn,
  );
  assert.equal(
    api.getExport(() => false),
    undefined,
  );
  assert.equal(api.getExport(() => false, true).length, 0);
});

test('synchronous-or-wait discovery scans a miss once and resolves when a matching module arrives', async () => {
  let reads = 0;
  const namespace = {
    get member() {
      reads++;
      return 'other';
    },
  };
  const api = fixture([namespace]);
  const pending = api.getExportOrWait((value: unknown) => value === 'wanted');
  assert.equal(pending.found, false);
  assert.equal(reads, 1);
  api.load({ value: 'wanted' });
  assert.equal(await pending.promise, 'wanted');
  const immediate = api.getExportOrWait((value: unknown) => value === namespace);
  assert.equal(immediate.found, true);
  assert.equal(immediate.value, namespace);
  assert.equal(reads, 1, 'matching the namespace still avoids invoking its getter');
});

test('ordinary waitForExport retains its one-scan matcher behavior', async () => {
  const marker = {};
  const api = fixture([marker]);
  let calls = 0;
  const waiting = api.waitForExport((value: unknown) => value === marker && ++calls === 2);
  assert.equal(calls, 1);
  api.load(marker);
  assert.equal(await waiting, marker);
  assert.equal(calls, 2);
});

function quietFixture() {
  const errors: unknown[][] = [];
  const context = createContext({ console: { ...console, error: (...args: unknown[]) => errors.push(args) } });
  runInContext(bundle.outputFiles[0].text, context);
  const api = context.Webpack;
  api.installWebpackHooks();
  const queue = context.webpackChunkwebapp;
  let next = 0;
  return {
    ...api,
    errors,
    load(value: unknown) {
      const id = `m${next++}`;
      let result: any;
      queue.push([[id], { [id]: (module: any) => (module.exports = value) }]);
      const module = { exports: {} };
      queue.at(-1)[1][id](module, module.exports, () => ({}));
      result = module.exports;
      return result;
    },
  };
}

function counted<T extends object>(values: T, reads: Record<string, number>): T {
  const namespace = {};
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(namespace, key, {
      enumerable: true,
      get() {
        reads[key] = (reads[key] ?? 0) + 1;
        return value;
      },
    });
  }
  return namespace as T;
}

test('patchers run in registration order, each seeing the previous output, before registry and watchers', () => {
  const api = quietFixture();
  const order: string[] = [];
  const source = {
    target() {
      return 'original';
    },
  };
  api.patchModuleExports((exports: any) => {
    order.push(`generic-1:${exports.target()}`);
  });
  api.patchExportFunction('target', (original: any) => {
    order.push(`fn-a:${original()}`);
    return function target() {
      return `a(${original()})`;
    };
  });
  api.patchModuleExports((exports: any) => {
    order.push(`generic-2:${exports.target()}`);
    return { ...exports, extra: 1 };
  });
  api.patchExportFunction('target', (original: any) => {
    order.push(`fn-b:${original()}`);
    return function target() {
      return `b(${original()})`;
    };
  });
  api.onModuleLoaded((exports: any) => {
    if (typeof exports?.target !== 'function') return;
    const registered = api.getExport((value: unknown) => value === exports);
    order.push(`loaded:${exports.target()}:${registered === exports}`);
  });
  api.forEachExport(
    (value: any) => typeof value === 'function' && value.name === 'target',
    (fn: any) => order.push(`watch:${fn()}`),
  );

  const exports = api.load(counted(source, {}));
  assert.deepEqual(order, [
    'generic-1:original',
    'fn-a:original',
    'generic-2:a(original)',
    'fn-b:a(original)',
    'loaded:b(a(original)):true',
    'watch:b(a(original))',
  ]);
  assert.equal(exports.target(), 'b(a(original))');
  assert.equal(exports.extra, 1);
  assert.deepEqual(api.errors, []);
});

test('every matching module is wrapped, including re-exports and hookable exports', () => {
  const api = quietFixture();
  api.installExportHooks();
  const wrapped: string[] = [];
  api.patchExportFunction(['first', 'second'], (original: any) => {
    wrapped.push(original.name);
    return function patched() {
      return `patched ${original()}`;
    };
  });
  function first() {
    return 'first';
  }
  function second() {
    return 'second';
  }
  function canEditMessage() {
    return false;
  }
  const a = api.load(counted({ first, canEditMessage }, {}));
  const b = api.load(counted({ reexport: first, second }, {}));
  const c = api.load(counted({ canEditMessage, other: 1 }, {}));
  assert.deepEqual(wrapped, ['first', 'first', 'second']);
  assert.equal(a.first(), 'patched first');
  assert.equal(b.reexport(), 'patched first');
  assert.equal(b.second(), 'patched second');

  const stop = api.hookExport('canEditMessage', (original: any) => () => !original());
  assert.equal(a.canEditMessage(), true);
  assert.equal(c.canEditMessage(), true);
  stop();
  assert.equal(a.canEditMessage(), false);
  assert.equal(c.canEditMessage(), false);
});

test('watchers see function exports and every runtime copy, once each', () => {
  const api = quietFixture();
  const seen: unknown[] = [];
  api.forEachExport(
    (value: any) => typeof value === 'function' && value.isRuntime === true,
    (runtime: unknown) => seen.push(runtime),
  );
  const one = Object.assign(() => {}, { isRuntime: true });
  const two = Object.assign(() => {}, { isRuntime: true });
  api.load(counted({ one }, {}));
  api.load(counted({ again: one, two }, {}));
  api.load(two);
  assert.deepEqual(seen, [one, two]);
});

test('one export walk is shared by compatible readers and redone after a replacement', () => {
  const api = quietFixture();
  for (const name of ['a', 'b', 'c']) api.patchExportFunction(name, (original: any) => original);
  api.forEachExport(
    () => false,
    () => {},
  );
  api.forEachExport(
    () => false,
    () => {},
  );
  const pending = api.waitForExport((value: unknown) => value === 'never');
  void pending;

  const reads: Record<string, number> = {};
  api.load(counted({ x: 1, y: () => {} }, reads));
  assert.deepEqual(reads, { x: 1, y: 1 });

  const replacedReads: Record<string, number> = {};
  function b() {}
  api.load(counted({ x: 1, b }, replacedReads));
  // Walked again after b's patcher rebuilt the exports; only x is still a getter there.
  assert.deepEqual(replacedReads, { x: 2, b: 1 });
});

test('a foreign patcher that mutates exports in place is seen by the next reader', () => {
  const api = quietFixture();
  function target() {
    return 'replacement';
  }
  api.patchExportFunction('placeholder', (original: any) => original);
  api.patchModuleExports((exports: any) => {
    if ('slot' in exports) exports.slot = target;
  });
  const seen: string[] = [];
  api.patchExportFunction('target', (original: any) => {
    seen.push(original());
    return original;
  });
  api.load({ slot: function placeholder() {} });
  assert.deepEqual(seen, ['replacement']);
});

test('skipped getters keep export names aligned with their values', () => {
  const api = quietFixture();
  const broken = () => {
    throw new Error('not ready');
  };
  let seen;
  api.patchModuleExportEntries((_: object, entries: { keys: string[]; values: unknown[] }) => {
    seen = [[...entries.keys], [...entries.values]];
  });
  api.load(
    Object.defineProperties(
      { first: 1 },
      {
        early: { enumerable: true, get: broken },
        second: { enumerable: true, value: undefined },
        late: { enumerable: true, get: broken },
        last: { enumerable: true, value: 3 },
      },
    ),
  );
  assert.deepEqual(seen, [
    ['first', 'second', 'last'],
    [1, undefined, 3],
  ]);
});

test('throwing getters, patchers, wraps and callbacks are isolated and logged', () => {
  const api = quietFixture();
  const ran: string[] = [];
  api.patchModuleExports(() => {
    throw new Error('patcher');
  });
  api.patchExportFunction('boom', () => {
    throw new Error('wrap');
  });
  api.patchExportFunction('ok', (original: any) => {
    ran.push('ok');
    return original;
  });
  api.forEachExport(
    (value: any) => typeof value === 'function',
    () => {
      throw new Error('callback');
    },
  );
  api.onModuleLoaded(() => ran.push('later callback'));

  const namespace = {};
  Object.defineProperties(namespace, {
    broken: {
      enumerable: true,
      get() {
        throw new Error('getter');
      },
    },
    boom: { enumerable: true, value: function boom() {} },
    ok: { enumerable: true, value: function ok() {} },
  });
  const exports = api.load(namespace);
  assert.equal(exports.boom, (namespace as any).boom, 'a throwing wrap leaves its export unwrapped');
  assert.deepEqual(ran, ['ok', 'later callback']);
  assert.deepEqual(
    api.errors.map((args: unknown[]) => (args[1] as Error).message),
    ['patcher', 'wrap', 'callback'],
  );
  assert.equal(
    api.getExport((value: any) => value?.name === 'ok'),
    (namespace as any).ok,
  );
});

test('function names are read once per walk and a throwing name aborts each name patcher like before', () => {
  const api = quietFixture();
  const seen: string[] = [];
  api.patchExportFunction('a', (original: any) => (seen.push('a'), original));
  api.patchExportFunction('b', (original: any) => (seen.push('b'), original));
  const stopC = api.patchExportFunction('c', (original: any) => (seen.push('c'), original));
  stopC();
  stopC();
  let nameReads = 0;
  const fn = () => {};
  Object.defineProperty(fn, 'name', {
    get() {
      nameReads++;
      return 'other';
    },
  });
  api.load({ fn, a: 1 });
  assert.equal(nameReads, 1);

  function a() {}
  function c() {}
  const hostile = () => {};
  Object.defineProperty(hostile, 'name', {
    get() {
      throw new Error('name');
    },
  });
  const exports = api.load({ a, hostile, c });
  assert.equal(exports.a, a, 'the throwing name aborts the patcher before it returns');
  assert.deepEqual(seen, ['a']);
  assert.deepEqual(
    api.errors.map((args: unknown[]) => (args[1] as Error).message),
    ['name', 'name'],
  );
});

test('a chunk pushed through a runtime push is wrapped once and its modules still register', () => {
  const context = createContext({ console });
  runInContext(bundle.outputFiles[0].text, context);
  const api = context.Webpack;
  api.installWebpackHooks();
  const queue = context.rspackChunkGantryV2;
  const installed: Record<string, any> = {};
  const nativePush = queue.push.bind(queue);
  // Like rspack's jsonp callback: install the factories, then forward to the native push.
  queue.push = (chunk: any) => {
    installed.runtimeModule = chunk[1].runtimeModule;
    return nativePush(chunk);
  };
  let walks = 0;
  const modules = new Proxy(
    { runtimeModule: (module: any) => (module.exports = { marker: 'runtime' }) },
    {
      ownKeys(target) {
        walks++;
        return Reflect.ownKeys(target);
      },
    },
  );
  queue.push([['runtime-chunk'], modules]);
  assert.equal(walks, 1);
  const module = { exports: {} };
  installed.runtimeModule(module, module.exports, () => ({}));
  assert.equal(api.getExport((value: any) => value?.marker === 'runtime')?.marker, 'runtime');
});
