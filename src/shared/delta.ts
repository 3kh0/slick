// Quill Delta shape from Slack's composer. Declared, not imported: Slick never
// bundles Quill. See https://github.com/slab/delta

export type DeltaOp = ({ insert?: string | object } | { delete?: number } | { retain?: number }) & {
  attributes?: Record<string, any>;
};

export declare class Delta {
  // Brand so a plain `{ ops }` can't satisfy it: Slack calls methods on the result.
  private _quillDeltaBrand: never;
  ops: DeltaOp[];
}

/**
 * Splits each op's text into runs inside and outside code blocks. Quill formats a
 * code block on the newline ending each line, not on the line's text.
 */
export function codeBlockRuns(ops: readonly DeltaOp[]): { text: string; codeBlock: boolean }[][] {
  const runs: { text: string; codeBlock: boolean }[][] = ops.map(() => []);
  let codeBlock = false;
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    if (!('insert' in op) || typeof op.insert !== 'string') continue;
    for (const line of op.insert.split(/(?<=\n)/).toReversed()) {
      if (line.endsWith('\n')) codeBlock = !!op.attributes?.['code-block'];
      const next = runs[i][0];
      if (next?.codeBlock === codeBlock) next.text = line + next.text;
      else runs[i].unshift({ text: line, codeBlock });
    }
  }
  return runs;
}
