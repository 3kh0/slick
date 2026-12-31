import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatUpdateSize } from './updateStatus.ts';

test('update sizes carry rounded megabytes into gigabytes', () => {
  assert.equal(formatUpdateSize(1073217535), '1023 MB');
  assert.equal(formatUpdateSize(1073217536), '1.0 GB');
  assert.equal(formatUpdateSize(1073741000), '1.0 GB');
  assert.equal(formatUpdateSize(1073741823), '1.0 GB');
  assert.equal(formatUpdateSize(1073741824), '1.0 GB');
  assert.equal(formatUpdateSize(2 * 1024 ** 3), '2.0 GB');
  assert.equal(formatUpdateSize(10 * 1024 ** 3), '10 GB');
  assert.equal(formatUpdateSize(1024 ** 4), '1024 GB');
  assert.equal(formatUpdateSize(-(1024 ** 2)), '-1.0 MB');
  assert.equal(formatUpdateSize(Infinity), 'Infinity MB');
  assert.equal(formatUpdateSize(NaN), 'NaN MB');
  assert.equal(formatUpdateSize(0), '0.0 MB');
  assert.equal(formatUpdateSize(5 * 1024 ** 2), '5.0 MB');
  assert.equal(formatUpdateSize(12 * 1024 ** 2), '12 MB');
});
