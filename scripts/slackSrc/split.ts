import vm from 'node:vm';
import { transform } from 'esbuild';

const CHUNK_GLOBALS = ['rspackChunkGantryV2', 'rspackChunkwebapp', 'webpackChunkwebapp'];

export type ModuleSource = { id: string; source: string };

// Runs a chunk against stub chunk arrays to read the module factories it pushes; the factories never run.
// node:vm is not a security boundary, so the context holds nothing from this realm to climb out through.
export function splitChunk(code: string, filename = 'chunk.js'): ModuleSource[] {
  const sandbox = Object.create(null) as Record<string, unknown[]>;
  const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  vm.runInContext(`self = window = globalThis; ${CHUNK_GLOBALS.map((name) => `${name} = [];`).join(' ')}`, context);
  try {
    vm.runInContext(code, context, { filename, timeout: 10_000 });
  } catch {
    // Entry bundles may run startup code that needs a DOM; the pushes before it still count.
  }
  const modules: ModuleSource[] = [];
  for (const name of CHUNK_GLOBALS) {
    for (const entry of sandbox[name] as unknown[][]) {
      const factories = entry?.[1];
      if (!factories || typeof factories !== 'object') continue;
      for (const [id, factory] of Object.entries(factories)) {
        if (typeof factory === 'function') modules.push({ id, source: Function.prototype.toString.call(factory) });
      }
    }
  }
  return modules;
}

export async function formatModule(source: string): Promise<string> {
  try {
    const { code } = await transform(`(${source})`, { loader: 'js', minify: false, legalComments: 'none' });
    return code;
  } catch {
    return source;
  }
}
