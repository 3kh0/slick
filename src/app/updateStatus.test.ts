import assert from 'node:assert/strict';
import { test } from 'node:test';
import { megabytes } from './updateStatus.ts';

test('update sizes carry rounded megabytes into gigabytes', () => {
  assert.equal(megabytes(1073217535), '1023 MB');
  assert.equal(megabytes(1073217536), '1.0 GB');
  assert.equal(megabytes(1073741000), '1.0 GB');
  assert.equal(megabytes(1073741823), '1.0 GB');
  assert.equal(megabytes(1073741824), '1.0 GB');
  assert.equal(megabytes(2 * 1024 ** 3), '2.0 GB');
  assert.equal(megabytes(10 * 1024 ** 3), '10 GB');
  assert.equal(megabytes(1024 ** 4), '1024 GB');
  assert.equal(megabytes(-(1024 ** 2)), '-1.0 MB');
  assert.equal(megabytes(Infinity), 'Infinity MB');
  assert.equal(megabytes(NaN), 'NaN MB');
  assert.equal(megabytes(0), '0.0 MB');
  assert.equal(megabytes(5 * 1024 ** 2), '5.0 MB');
  assert.equal(megabytes(12 * 1024 ** 2), '12 MB');
});
