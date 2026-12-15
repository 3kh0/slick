import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents:
      "export * as webpack from './src/app/slack/webpack.ts'; export * as blocks from './src/app/slack/blocks.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'iife',
  globalName: 'Blocks',
});

function fixture() {
  const context = createContext({ console, document: { querySelector: () => null } });
  runInContext(bundle.outputFiles[0]!.text, context);
  const { webpack, blocks } = context.Blocks;
  webpack.installWebpackHooks();
  const queue = (context.webpackChunkwebapp ??= []);
  return {
    blocks,
    load(value: unknown) {
      const id = `m${queue.length}`;
      queue.push([[id], { [id]: (module: any) => (module.exports = value) }]);
      const module = { exports: {} };
      queue.at(-1)[1][id](module, module.exports, () => ({}));
    },
  };
}

class Delta {
  ops: unknown[];
  constructor(ops: unknown[] = []) {
    this.ops = ops;
  }
  insert() {}
  retain() {}
  concat() {}
  compose() {}
}

// The shared export walk reads `name`; only a Block Kit lookup reads `displayName`.
function counted(name: string) {
  const counter = { reads: 0, fn: () => '' };
  Object.defineProperty(counter.fn, 'name', { value: name });
  Object.defineProperty(counter.fn, 'displayName', {
    get() {
      counter.reads++;
      return undefined;
    },
  });
  return counter;
}

test('converters are looked up on first use, in one scan, not as modules load', () => {
  const { blocks, load } = fixture();
  const toBlocks = counted('convertDeltaToBlocks');
  load({ a: toBlocks.fn, b: () => '' });
  load({ Delta });
  load({ convertBlocksToPlainText() {}, convertBlocksToMarkdown() {} });
  load({ late() {} });
  assert.equal(toBlocks.reads, 0);

  // Both lookups succeed, so it gets as far as reading Slack's state.
  assert.throws(() => blocks.fromDeltaNow([]), /redux store unavailable/);
  assert.equal(toBlocks.reads, 1);
  assert.throws(() => blocks.fromDeltaNow([]), /redux store unavailable/);
  load({ later() {} });
  assert.equal(toBlocks.reads, 1);
});

test('conversions wait for converters that load after first use', async () => {
  const { blocks, load } = fixture();
  load({ convertDeltaToBlocks() {} });
  assert.throws(() => blocks.fromDeltaNow([]), /has not loaded/);
  const api = await blocks.blocksReady;
  const delta = api.makeDelta(['op']);
  load({ Delta });
  assert.deepEqual((await delta).ops, ['op']);
  assert.throws(() => blocks.fromDeltaNow([]), /redux store unavailable/);
});

test('a converter that loads after an earlier lookup is ready for the first synchronous call', async () => {
  const { blocks, load } = fixture();
  const api = await blocks.blocksReady;
  load({ Delta });
  await api.makeDelta([]);
  load({ convertDeltaToBlocks() {} });
  await Promise.resolve();
  assert.throws(() => blocks.fromDeltaNow([]), /redux store unavailable/);
});
