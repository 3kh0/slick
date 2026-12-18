import type { CaptionLineWord } from '../captions.ts';
import { highlightParts } from '../transcript.ts';

/** Runs of words that are all finished, or all still being said. */
export function captionRuns(words: readonly CaptionLineWord[]): CaptionLineWord[] {
  const runs: CaptionLineWord[] = [];
  for (const word of words) {
    const run = runs.at(-1);
    if (run && run.partial === word.partial) run.text += ` ${word.text}`;
    else runs.push({ ...word });
  }
  return runs;
}

/** A caption's words, with what's still being said underlined and any search matches marked. */
export function CaptionText({ words, query = '' }: { words: readonly CaptionLineWord[]; query?: string }) {
  return (
    <>
      {captionRuns(words).map((run, index) => {
        const parts = highlightParts(run.text, query).map((part, at) =>
          part.match ? <mark key={at}>{part.text}</mark> : part.text,
        );
        return (
          <React.Fragment key={index}>
            {index > 0 && ' '}
            {run.partial ? (
              <span className="sbh-caption-partial" title="Still being said">
                {parts}
              </span>
            ) : (
              parts
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}
