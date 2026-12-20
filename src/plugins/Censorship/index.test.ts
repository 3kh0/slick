import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: [new URL('./index.ts', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { default: Censorship } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

type SlicePatch = { slice: string; active: boolean };

function fixture(terms = '') {
  const patches: SlicePatch[] = [];
  let refreshes = 0;
  const config: Record<string, unknown> = {
    filterProfanity: false,
    terms,
    style: 'mask',
    replacement: '*',
    keepFirstLetter: false,
    keepLastLetter: false,
    censorFixedLength: 0,
    preserveCase: true,
    substitutionMark: false,
    allowlist: '',
    wordMatchMethod: 'exact',
    wordRepeat: true,
    wordSeparators: false,
  };

  const plugin = new Censorship(
    {
      redux: {
        patchSlice(slice: string) {
          const patch = { slice, active: true };
          patches.push(patch);
          return () => {
            patch.active = false;
          };
        },
        mapEntries: (bucket: any) => bucket,
        refresh() {
          refreshes++;
        },
      },
      patchComponent() {},
      notifications: { transform() {} },
    },
    config,
  );

  return {
    plugin,
    config,
    patches,
    activePatches: () => patches.filter((patch) => patch.active),
    refreshes: () => refreshes,
  };
}

test('messages slice patch is skipped when no censorship terms are configured', () => {
  const f = fixture('');
  f.plugin.start();
  assert.equal(f.patches.length, 0);

  f.config.terms = 'spoiler';
  f.plugin.onSettingsChange();
  assert.equal(f.activePatches().length, 1);
  assert.equal(f.activePatches()[0]!.slice, 'messages');
  assert.equal(f.refreshes(), 0);

  f.config.terms = 'spoiler, leak';
  f.plugin.onSettingsChange();
  assert.equal(f.activePatches().length, 1);
  assert.equal(f.refreshes(), 1);

  f.config.terms = '';
  f.plugin.onSettingsChange();
  assert.equal(f.activePatches().length, 0);
  assert.equal(f.refreshes(), 1);
});
