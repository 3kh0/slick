import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  appendJsonl,
  choosePort,
  claimState,
  orphanPid,
  preferredPort,
  readJsonl,
  readState,
  writeState,
} from './devState.ts';

test('preferredPort is stable per checkout and stays in range', () => {
  const a = preferredPort('/repos/slick');
  assert.equal(preferredPort('/repos/slick'), a);
  assert.notEqual(preferredPort('/worktrees/slick/other'), a);
  for (const root of ['/a', '/b', 'C:\\work\\slick']) {
    const port = preferredPort(root);
    assert.ok(port >= 9300 && port < 9700, `${root} → ${port}`);
  }
});

test('choosePort skips a port that is taken', async (t) => {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const taken = (server.address() as net.AddressInfo).port;
  if (taken < 9300 || taken >= 9700) {
    const free = await choosePort(9300);
    assert.ok(free >= 9300 && free < 9700);
    return;
  }
  assert.notEqual(await choosePort(taken), taken);
});

test('readState ignores a state file whose runner has exited', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  const base = { port: 9300, profile: dir, label: 'x', startedAt: new Date().toISOString(), ready: true };

  const runner = (pid: number) => pid === process.pid;

  writeState({ ...base, runnerPid: process.pid }, file);
  assert.equal(readState(file, runner)?.runnerPid, process.pid);
  assert.equal(readState(file), null, 'a pid that is not a dev runner');

  writeState({ ...base, runnerPid: 2 ** 22 + 12345 }, file);
  assert.equal(readState(file, runner), null);
  assert.equal(claimState({ ...base, runnerPid: process.pid }, file, runner), true, 'a stale file is replaced');
  assert.equal(claimState({ ...base, runnerPid: 2 }, file, runner), false, 'a live runner keeps it');
});

test('claimState gives way while another runner is claiming', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  const state = { runnerPid: 1, profile: dir, label: 'x', startedAt: '', ready: false };
  fs.writeFileSync(`${file}.lock`, '1');
  assert.equal(
    claimState(state, file, () => false),
    false,
  );
  fs.utimesSync(`${file}.lock`, 0, 0);
  assert.equal(
    claimState(state, file, () => false),
    true,
    'an abandoned lock is cleared',
  );
  assert.equal(fs.existsSync(`${file}.lock`), false);
});

test('orphanPid finds only an Electron whose runner is gone', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  writeState({ runnerPid: 1, electronPid: 2, profile: dir, label: 'x', startedAt: '', ready: true }, file);
  const yes = () => true;
  const no = () => false;
  assert.equal(orphanPid(file, no, yes), 2);
  assert.equal(orphanPid(file, yes, yes), undefined);
  assert.equal(orphanPid(file, no, no), undefined, 'a reused pid');
});

test('appendJsonl recreates a deleted folder', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'gone', 'log.jsonl');
  appendJsonl(file, { a: 1 });
  assert.deepEqual(readJsonl(file), [{ a: 1 }]);
});

test('readJsonl skips torn lines', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-dev-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'log.jsonl');
  appendJsonl(file, { a: 1 });
  fs.appendFileSync(file, '{"a": 2');
  assert.deepEqual(readJsonl(file), [{ a: 1 }]);
  assert.deepEqual(readJsonl(path.join(dir, 'missing.jsonl')), []);
});
