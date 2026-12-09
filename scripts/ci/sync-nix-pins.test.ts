import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./sync-nix-pins.sh', import.meta.url));
const skip = ['bash', 'jq'].find((command) => spawnSync(command, ['--version']).status !== 0);
const options = { skip: skip ? `${skip} is required` : false };
const original = { build: 159, electron: 43, nodeModulesHash: 'sha256-b2xk' };
const refreshedHash = 'sha256-ZmFrZQ==';

function run(t: TestContext, version = 'v45.6.0', mode = '', build = '168') {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'slick-nix-pins-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'packaging/nix'), { recursive: true });
  mkdirSync(path.join(dir, 'slack/lib/slack'), { recursive: true });
  writeFileSync(path.join(dir, 'packaging/nix/pins.json'), JSON.stringify(original));
  writeFileSync(path.join(dir, 'slack/lib/slack/version'), `${version}\n`);
  writeFileSync(path.join(dir, 'calls'), '');
  const nix = path.join(dir, 'nix');
  writeFileSync(
    nix,
    `#!/bin/sh
set -eu
case "$*" in
  *--expr*)
    echo slack >> calls
    test "$NIXPKGS_ALLOW_UNFREE" = 1
    if [ "$MODE" = slack-error ]; then echo 'Slack build failed' >&2; exit 1; fi
    printf '%s/slack\n' "$PWD"
    ;;
  *slick.nodeModules*)
    echo nodeModules >> calls
    case "$MODE" in
      hash) echo 'got: ${refreshedHash}' >&2; exit 1 ;;
      error) echo 'dependency download failed' >&2; exit 1 ;;
    esac
    ;;
  'build .#slick --no-link -L')
    echo slick >> calls
    if [ "$MODE" = final-error ]; then echo 'Slick build failed' >&2; exit 1; fi
    ;;
  *) echo "unexpected nix arguments: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(nix, 0o755);
  const result = spawnSync('bash', [script, build], {
    cwd: dir,
    env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, MODE: mode },
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return {
    ...result,
    pins: JSON.parse(readFileSync(path.join(dir, 'packaging/nix/pins.json'), 'utf8')),
    calls: readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean),
  };
}

for (const version of ['v45.6.0', '45.6.0']) {
  test(`pins Slack's runtime major from ${version}, preserving a valid dependency hash`, options, (t) => {
    const result = run(t, version);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.pins, { ...original, build: 168, electron: 45 });
    assert.deepEqual(result.calls, ['slack', 'nodeModules', 'slick']);
  });
}

test('refreshes a stale dependency hash before the final build', options, (t) => {
  const result = run(t, 'v45.6.0', 'hash');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.pins, { build: 168, electron: 45, nodeModulesHash: refreshedHash });
  assert.deepEqual(result.calls, ['slack', 'nodeModules', 'slick']);
});

test('rejects an invalid Slack runtime version before building dependencies', options, (t) => {
  const result = run(t, 'not-a-version');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could not read Slack's Electron major/);
  assert.deepEqual(result.pins, { ...original, build: 168 });
  assert.deepEqual(result.calls, ['slack']);
});

for (const [mode, message, calls] of [
  ['slack-error', /Slack build failed/, ['slack']],
  ['error', /node_modules failed for a reason other than a stale hash/, ['slack', 'nodeModules']],
  ['final-error', /Slick build failed/, ['slack', 'nodeModules', 'slick']],
] as const) {
  test(`propagates ${mode} without treating it as a hash refresh`, options, (t) => {
    const result = run(t, 'v45.6.0', mode);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.equal(result.pins.nodeModulesHash, original.nodeModulesHash);
    assert.deepEqual(result.calls, calls);
  });
}
