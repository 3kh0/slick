import assert from 'node:assert/strict';
import test from 'node:test';
import { FRAMELESS_ARG, frameOptions } from './unifiedTitleBar.ts';

const main = { webPreferences: { additionalArguments: ['--window-type=main'] } };
const on = { plugins: { UnifiedTitleBar: { enabled: true } } };

test('frames only the Linux main window, unless turned off', () => {
  const framed = frameOptions(main, 'linux', on);
  assert.equal(framed.frame, false);
  assert.ok(framed.webPreferences?.additionalArguments?.includes(FRAMELESS_ARG));
  assert.equal(frameOptions(main, 'darwin', on), main);
  assert.equal(frameOptions(main, 'linux', {}).frame, false);
  assert.equal(frameOptions(main, 'linux', null), main);
  assert.equal(frameOptions(main, 'linux', { plugins: { UnifiedTitleBar: { enabled: false } } }), main);
  assert.equal(frameOptions(main, 'linux', { ...on, enabled: false }), main);
  const other = { webPreferences: { additionalArguments: ['--window-type=huddle'] } };
  assert.equal(frameOptions(other, 'linux', on), other);
});
