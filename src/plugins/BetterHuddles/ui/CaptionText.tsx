import { type CaptionLineWord, captionRuns } from '../captions.ts';
import { highlightParts } from '../transcript.ts';

/** A caption's words, with the word being said underlined and any search matches marked. */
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
              <span className="sbh-caption-partial" title="Being said">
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
