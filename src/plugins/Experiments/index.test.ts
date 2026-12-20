import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { default: Experiments } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

type SlicePatch = {
  slice: string;
  map: (name: string, value: any) => any;
  addedKeys?: () => Iterable<string>;
  active: boolean;
};

function fixture(stored: Record<string, string> = {}) {
  const patches: SlicePatch[] = [];
  let refreshes = 0;
  let saved: Record<string, string> = { ...stored };

  class FakeStore<T> {
    private value: T;
    constructor(initial: T) {
      this.value = initial;
    }
    get() {
      return this.value;
    }
    set(next: T) {
      this.value = next;
    }
    use() {
      return this.value;
    }
  }

  const plugin = new Experiments(
    {
      Store: FakeStore,
      storage: {
        get: async () => saved,
        set: async (_key: string, value: Record<string, string>) => {
          saved = value;
          return true;
        },
      },
      redux: {
        patchSlice(slice: string, map: (name: string, value: any) => any, addedKeys?: () => Iterable<string>) {
          const patch: SlicePatch = { slice, map, addedKeys, active: true };
          patches.push(patch);
          return () => {
            patch.active = false;
          };
        },
        getRawState: () => ({ experiments: {} }),
        refresh() {
          refreshes++;
        },
      },
      settings: {
        addTab() {},
      },
    },
    {},
  );

  const previousReact = (globalThis as any).React;
  (globalThis as any).React = { createElement: () => null };
  const restore = () => {
    (globalThis as any).React = previousReact;
  };

  return {
    plugin,
    patches,
    activePatches: () => patches.filter((patch) => patch.active),
    refreshes: () => refreshes,
    restore,
  };
}

test('experiments slice patch is skipped when idle and toggled with overrides', async () => {
  const f = fixture();
  try {
    await f.plugin.start();
    assert.equal(f.patches.length, 0);

    f.plugin.setOverride('exp_a', 'treatment');
    assert.equal(f.activePatches().length, 1);
    assert.equal(f.activePatches()[0]!.slice, 'experiments');
    assert.equal(f.activePatches()[0]!.map('exp_a', undefined)?.group, 'treatment');
    assert.equal(f.refreshes(), 0);

    f.plugin.setOverride('exp_b', 'control');
    assert.equal(f.activePatches().length, 1);
    assert.equal(f.refreshes(), 1);

    f.plugin.clearOverrides();
    assert.equal(f.activePatches().length, 0);
    assert.equal(f.refreshes(), 1);
  } finally {
    f.restore();
  }
});

test('experiments slice patch installs on start when saved overrides exist', async () => {
  const f = fixture({ exp_a: 'treatment' });
  try {
    await f.plugin.start();
    assert.equal(f.activePatches().length, 1);
    assert.equal(f.activePatches()[0]!.map('exp_a', undefined)?.group, 'treatment');
  } finally {
    f.restore();
  }
});
