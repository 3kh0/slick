import assert from 'node:assert/strict';
import fs from 'node:fs';
import NodeModule, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import vm from 'node:vm';
import { warmCache } from './warmCache.ts';

const proto = NodeModule.prototype as any;
const compile = proto._compile;
const { Script } = vm;
afterEach(() => {
  proto._compile = compile;
  vm.Script = Script;
});

function slack(source: string) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'slick-warm-cache-')));
  const dist = path.join(root, 'app.asar', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const bundle = path.join(dist, 'main.bundle.cjs');
  fs.writeFileSync(bundle, source);
  fs.writeFileSync(path.join(dist, 'other.cjs'), 'exports.name = __filename;');
  const cache = path.join(root, 'cache');
  const outcomes: string[] = [];
  vm.Script = class extends Script {
    constructor(code: string, options: vm.ScriptOptions) {
      super(code, options);
      outcomes.push(options.cachedData ? (this.cachedDataRejected ? 'rejected' : 'hit') : 'miss');
    }
  } as typeof Script;
  const launch = () => {
    proto._compile = compile;
    const save = warmCache(cache, /main\.bundle\.cjs$/);
    const require = createRequire(import.meta.url);
    delete require.cache[bundle];
    return { exports: require(bundle), save };
  };
  return { bundle, cache, outcomes, launch, files: () => fs.readdirSync(cache) };
}

const SOURCE = `
  exports.other = require('./other.cjs').name;
  exports.resolved = require.resolve('./other.cjs');
  exports.self = [this === exports, module.exports === exports, __filename, __dirname];
  exports.late = () => 'late';
  exports.load = () => import('node:path');
`;

test('the second launch runs Slack from the saved cache with the usual module globals', async () => {
  const { bundle, outcomes, launch } = slack(SOURCE);
  const first = launch();
  first.exports.late();
  first.save();
  const { exports } = launch();
  assert.deepEqual(outcomes, ['miss', 'hit']);
  const other = path.join(path.dirname(bundle), 'other.cjs');
  assert.equal(exports.other, other);
  assert.equal(exports.resolved, other);
  assert.deepEqual(exports.self, [true, true, bundle, path.dirname(bundle)]);
  assert.equal(exports.late(), 'late');
  assert.equal((await exports.load()).sep, path.sep);
});

test('a damaged cache is ignored and replaced', () => {
  const { cache, outcomes, launch, files } = slack(SOURCE);
  launch().save();
  const file = path.join(cache, files()[0]!);
  const good = fs.readFileSync(file);
  const bad = Buffer.from(good);
  bad[bad.length >> 1]! ^= 0xff;
  for (const damaged of [bad, good.subarray(0, 100), Buffer.alloc(0)]) {
    fs.writeFileSync(file, damaged);
    const { exports, save } = launch();
    assert.equal(exports.late(), 'late');
    save();
  }
  launch();
  assert.deepEqual(outcomes, ['miss', 'miss', 'miss', 'miss', 'hit']);
});

test('a Slack update leaves only its own cache behind', () => {
  const { bundle, launch, files } = slack(SOURCE);
  launch().save();
  const [old] = files();
  fs.writeFileSync(bundle, `${SOURCE}exports.updated = true;`);
  const { exports, save } = launch();
  assert.equal(exports.updated, true);
  save();
  assert.equal(files().length, 1);
  assert.notEqual(files()[0], old);
});

test("Slack's own errors come through once", () => {
  const { launch } = slack('globalThis.warmCacheRuns = (globalThis.warmCacheRuns ?? 0) + 1; throw new Error("boom");');
  assert.throws(launch, /boom/);
  assert.equal((globalThis as any).warmCacheRuns, 1);
});
