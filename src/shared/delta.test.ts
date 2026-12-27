import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeBlockRuns, type DeltaOp } from './delta.ts';

test('marks the lines a code-block newline closes, including ones sharing an op', () => {
  const ops: DeltaOp[] = [{ insert: 'before\nfirst' }, { insert: '\n', attributes: { 'code-block': true } }];
  assert.deepEqual(codeBlockRuns(ops), [
    [
      { text: 'before\n', codeBlock: false },
      { text: 'first', codeBlock: true },
    ],
    [{ text: '\n', codeBlock: true }],
  ]);
});

test('a plain newline ends the code block, and embeds have no runs', () => {
  const ops: DeltaOp[] = [
    { insert: 'code' },
    { insert: '\n', attributes: { 'code-block': true } },
    { insert: { slackemoji: 'wave' } },
    { insert: ' after\n' },
  ];
  assert.deepEqual(codeBlockRuns(ops), [
    [{ text: 'code', codeBlock: true }],
    [{ text: '\n', codeBlock: true }],
    [],
    [{ text: ' after\n', codeBlock: false }],
  ]);
});
