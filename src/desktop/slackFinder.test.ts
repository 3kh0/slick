import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'slick-finder-test-')), 'slackFinder.mjs');
const shims: Record<string, string> = {
  './paths.js': `export const settingsDir = () => '';`,
  './linuxArm64SlackPaths.js': `export const downloadedSlackResources = () => '';`,
};
await build({
  entryPoints: [new URL('./slackFinder.ts', import.meta.url).pathname],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  plugins: [
    {
      name: 'finder-fixture',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, (args) =>
          Object.hasOwn(shims, args.path) ? { path: args.path, namespace: 'fixture' } : undefined,
        );
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({
          contents: shims[args.path],
          loader: 'js',
        }));
      },
    },
  ],
});
const { pickSlackResources, resolveWindowsResources, slackInstallKind, slackDownloadUrl } = await import(bundle);

test('WindowsApps identifies the package format without assuming a Store install', (t) => {
  const override = process.env.SLICK_SLACK_RESOURCES;
  delete process.env.SLICK_SLACK_RESOURCES;
  t.after(() => {
    if (override === undefined) delete process.env.SLICK_SLACK_RESOURCES;
    else process.env.SLICK_SLACK_RESOURCES = override;
  });

  for (const arch of ['x64', 'arm64']) {
    const asar = `C:\\Program Files\\WindowsApps\\com.tinyspeck.slackdesktop_4.53.287.0_${arch}__8yrtsj140pw4g\\app\\resources\\app.asar`;
    assert.equal(slackInstallKind(asar), 'msix');
    assert.equal(slackInstallKind(asar.replaceAll('\\', '/')), 'msix');
  }
});

test('recognises Slack installed through Flatpak', (t) => {
  const override = process.env.SLICK_SLACK_RESOURCES;
  delete process.env.SLICK_SLACK_RESOURCES;
  t.after(() => {
    if (override === undefined) delete process.env.SLICK_SLACK_RESOURCES;
    else process.env.SLICK_SLACK_RESOURCES = override;
  });

  for (const root of ['/var/lib/flatpak', '/home/user/.local/share/flatpak']) {
    const asar = `${root}/app/com.slack.Slack/current/active/files/extra/resources/app.asar`;
    assert.equal(slackInstallKind(asar), 'flatpak');
  }
});

test('update destinations offer direct downloads on each platform', () => {
  assert.equal(slackDownloadUrl('win32'), 'https://slack.com/downloads/windows');
  assert.equal(slackDownloadUrl('darwin'), 'https://slack.com/downloads/mac');
  assert.equal(slackDownloadUrl('linux'), 'https://slack.com/downloads/linux');
});

const installs = {
  oldSquirrel: { arch: 'x64', electronMajor: 43 },
  store: { arch: 'x64', electronMajor: 44 },
  armStore: { arch: 'arm64', electronMajor: 44 },
};
const probe = {
  arch: (resources: string) => installs[resources as keyof typeof installs]?.arch ?? '',
  electronMajor: (resources: string) => installs[resources as keyof typeof installs]?.electronMajor ?? 0,
};

test('prefers the install whose Electron major matches Slick', () => {
  assert.equal(
    pickSlackResources(['oldSquirrel', 'store'], probe, {
      arch: 'x64',
      electronMajor: 44,
    }),
    'store',
  );
});

test('never trades arch for an Electron match', () => {
  assert.equal(
    pickSlackResources(['oldSquirrel', 'armStore'], probe, {
      arch: 'x64',
      electronMajor: 44,
    }),
    'oldSquirrel',
  );
});

test('falls back to the first candidate when nothing matches', () => {
  assert.equal(
    pickSlackResources(['unknown', 'other'], probe, {
      arch: 'x64',
      electronMajor: 44,
    }),
    'unknown',
  );
  assert.equal(pickSlackResources([], probe), '');
});

test('caches Windows Slack discovery and skips MSIX registry lookup while valid', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-win-cache-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cacheFile = path.join(dir, 'slack-path-cache.json');
  let msixCalls = 0;
  let existing = new Set(['store']);
  let standaloneList: string[] = [];

  const run = (electronMajor = 44) =>
    resolveWindowsResources({
      cacheFile,
      ours: { arch: 'x64', electronMajor },
      hasAsar: (r: string) => existing.has(r),
      standalone: () => standaloneList,
      msix: () => {
        msixCalls += 1;
        return ['store'];
      },
      probe,
    });

  assert.equal(run(), 'store');
  assert.equal(msixCalls, 1);

  assert.equal(run(), 'store');
  assert.equal(msixCalls, 1, 'warm boot reuses cache without querying MSIX');

  // MSIX update replaces the versioned folder, invalidating hasAsar.
  existing = new Set(['store-v2']);
  assert.equal(run(), 'store');
  assert.equal(msixCalls, 2);

  // Electron major bump invalidates cache.
  existing = new Set(['store']);
  assert.equal(run(45), 'store');
  assert.equal(msixCalls, 3);

  // New standalone Squirrel install invalidates cache.
  standaloneList = ['oldSquirrel'];
  existing = new Set(['store', 'oldSquirrel']);
  assert.equal(run(45), 'oldSquirrel');
  assert.equal(msixCalls, 4);
});
