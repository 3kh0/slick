import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export * as webpack from './webpack.ts'; export * as redux from './redux.ts';`,
    resolveDir: new URL('.', import.meta.url).pathname,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Slick',
});

function fixture() {
  const context = createContext({ console, queueMicrotask, setTimeout, clearTimeout });
  runInContext(bundle.outputFiles[0]!.text, context);
  const { webpack, redux } = context.Slick;
  webpack.installWebpackHooks();
  const queue = context.webpackChunkwebapp;
  const load = (id: string, value: unknown) => {
    queue.push([[id], { [id]: (module: any) => (module.exports = value) }]);
    const module = { exports: {} };
    queue.at(-1)[1][id](module, module.exports, () => ({}));
    return module.exports as any;
  };
  return { redux, load };
}

const kinds = { Thunk: 'Thunk', Fetcher: 'Fetcher' };

test('thunk creators register by meta name once their defining module has run', async () => {
  const { redux, load } = fixture();
  const factory = load('thunk-factory', {
    kinds,
    createThunk(_options: unknown, body: () => unknown) {
      return () => body();
    },
  });
  const order: string[] = [];
  const first = factory.createThunk({}, () => 'first');
  first.meta = { name: 'firstThunk' };
  queueMicrotask(() => order.push(`between:${!!redux.getThunkCreator('secondThunk')}`));
  const second = factory.createThunk({}, () => 'second');
  second.meta = { name: 'secondThunk' };
  const unnamed = factory.createThunk({}, () => 'unnamed');
  void unnamed;
  assert.equal(redux.getThunkCreator('firstThunk'), undefined, 'meta is read only after the module finishes');

  const waiting = redux.waitForThunkCreator('secondThunk');
  await Promise.resolve();
  order.push('flushed');
  assert.equal(redux.getThunkCreator('firstThunk')(), 'first');
  assert.equal((await waiting)(), 'second');
  assert.deepEqual(order, ['between:true', 'flushed']);
});

test('a creator named in a later microtask is still found', async () => {
  const { redux, load } = fixture();
  const factory = load('thunk-factory', { kinds, createThunk: (_o: unknown, body: () => unknown) => () => body() });
  let late: any;
  queueMicrotask(() => {
    queueMicrotask(() => {
      late.meta = { name: 'lateThunk' };
    });
    late = factory.createThunk({}, () => 'late');
  });
  const early = factory.createThunk({}, () => 'early');
  early.meta = { name: 'earlyThunk' };
  await new Promise((resolve) => setTimeout(resolve));
  assert.equal(redux.getThunkCreator('earlyThunk')(), 'early');
  assert.equal(redux.getThunkCreator('lateThunk')(), 'late');
});

test('a creator whose meta throws is logged without losing the others', async () => {
  const { redux, load } = fixture();
  const factory = load('thunk-factory', { kinds, createThunk: (_o: unknown, body: () => unknown) => () => body() });
  const broken = factory.createThunk({}, () => 'broken');
  Object.defineProperty(broken, 'meta', {
    get() {
      throw new Error('meta');
    },
  });
  const ok = factory.createThunk({}, () => 'ok');
  ok.meta = { name: 'okThunk' };
  const errors: unknown[] = [];
  const error = console.error;
  console.error = (...args: unknown[]) => errors.push(args[1]);
  try {
    await Promise.resolve();
  } finally {
    console.error = error;
  }
  assert.equal(redux.getThunkCreator('okThunk')(), 'ok');
  assert.equal((errors[0] as Error).message, 'meta');
});

test('only modules exporting the thunk kinds have createThunk wrapped', () => {
  const { load } = fixture();
  const lookalike = (_a: unknown, _b: unknown) => 'untouched';
  const other = load('other', { createThunk: lookalike });
  assert.equal(other.createThunk, lookalike);
});
