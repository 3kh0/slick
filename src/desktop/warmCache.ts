// Node's compile cache is taken as a module loads, so it misses the functions Slack compiles while starting up.
// This one is taken once Slack is running, and has them.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import NodeModule from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { crc32 } from 'node:zlib';

const SLACK_BUNDLE = /[\\/]app\.asar[\\/]dist[\\/][^\\/]+\.cjs$/;
const CHECKSUM_BYTES = 4;

/** V8 doesn't checksum cached code in release builds, and running damaged code can crash. */
function readChecked(file: string): Buffer | undefined {
  try {
    const stored = fs.readFileSync(file);
    const data = stored.subarray(CHECKSUM_BYTES);
    return stored.readUInt32LE(0) === crc32(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

function writeChecked(file: string, data: Buffer): void {
  const checksum = Buffer.alloc(CHECKSUM_BYTES);
  checksum.writeUInt32LE(crc32(data));
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, Buffer.concat([checksum, data]), { mode: 0o600 });
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

/** Compiles Slack's main bundles from the cache in `dir`. Call the result once Slack is up to save what was missing. */
export function warmCache(dir: string, bundle = SLACK_BUNDLE): () => void {
  const used = new Set<string>();
  const missing: { file: string; script: vm.Script }[] = [];
  const proto = NodeModule.prototype as any;
  const compile = proto._compile;

  proto._compile = function (this: any, content: string, filename: string, ...rest: unknown[]) {
    if (!bundle.test(filename)) return compile.call(this, content, filename, ...rest);
    let run: (...args: unknown[]) => unknown;
    try {
      const name = `${createHash('sha256').update(content).digest('hex').slice(0, 32)}.bin`;
      const file = path.join(dir, name);
      const cachedData = readChecked(file);
      const script = new vm.Script(NodeModule.wrap(content), {
        filename,
        cachedData,
        importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
      });
      run = script.runInThisContext();
      used.add(name);
      if (!cachedData || script.cachedDataRejected) missing.push({ file, script });
    } catch {
      return compile.call(this, content, filename, ...rest);
    }
    const require = Object.assign((id: string) => this.require(id), {
      resolve: (id: string, options?: object) => (NodeModule as any)._resolveFilename(id, this, false, options),
      main: process.mainModule,
      extensions: (NodeModule as any)._extensions,
      cache: (NodeModule as any)._cache,
    });
    return run.call(this.exports, this.exports, require, this, filename, path.dirname(filename));
  };

  return () => {
    if (missing.length === 0) return;
    fs.mkdirSync(dir, { recursive: true });
    for (const { file, script } of missing.splice(0)) writeChecked(file, script.createCachedData());
    for (const name of fs.readdirSync(dir)) if (!used.has(name)) fs.rmSync(path.join(dir, name), { force: true });
  };
}
