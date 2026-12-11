import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyTranscriptResult, captionLines, transcriptResultFrom, type HeldCaptionWord } from '../captions.ts';

const userIdOf = ({ externalUserId }: { externalUserId: string }) => /U[A-Z0-9]+/.exec(externalUserId)?.[0] ?? null;

function item(type: string, content: string, startTimeMs: number, endTimeMs: number, externalUserId = 'T1-UALICE') {
  return { type, content, startTimeMs, endTimeMs, attendee: { attendeeId: 'a', externalUserId } };
}

function event(resultId: string, items: unknown[]) {
  return { results: [{ resultId, isPartial: true, startTimeMs: 0, endTimeMs: 0, alternatives: [{ items }] }] };
}

describe('transcriptResultFrom', () => {
  it('joins punctuation onto the word before it and keeps each speaker', () => {
    const result = transcriptResultFrom(
      event('r1', [
        item('pronunciation', 'Hello', 1000, 1400),
        item('punctuation', ',', 1400, 1400),
        item('pronunciation', 'hi', 1500, 1700, 'T1-UBOB'),
        item('punctuation', '.', 1700, 1750, 'T1-UBOB'),
      ]),
      userIdOf,
    );
    assert.deepEqual(result, {
      resultId: 'r1',
      words: [
        { userId: 'UALICE', text: 'Hello,', startMs: 1000, endMs: 1400 },
        { userId: 'UBOB', text: 'hi.', startMs: 1500, endMs: 1750 },
      ],
    });
  });

  it("drops words from attendees it can't map, and punctuation with nothing before it", () => {
    const result = transcriptResultFrom(
      event('r1', [item('punctuation', '.', 0, 10), item('pronunciation', 'who', 10, 20, 'guest')]),
      userIdOf,
    );
    assert.deepEqual(result, { resultId: 'r1', words: [] });
  });

  it('fills in a missing end time with the current time', () => {
    const result = transcriptResultFrom(event('r1', [item('pronunciation', 'now', 900, 0)]), userIdOf, 5000);
    assert.equal(result?.words[0].endMs, 5000);
  });

  it('ignores status events and malformed results', () => {
    assert.equal(transcriptResultFrom({ type: 'started', eventTimeMs: 1 }, userIdOf), null);
    assert.equal(transcriptResultFrom({ results: [] }, userIdOf), null);
    assert.equal(transcriptResultFrom(null, userIdOf), null);
  });
});

function held(resultId: string, userId: string, text: string, startMs: number, receivedAt = 0): HeldCaptionWord {
  return { resultId, userId, text, startMs, endMs: startMs + 300, receivedAt };
}

describe('applyTranscriptResult', () => {
  it('replaces an earlier version of the same result and keeps words in spoken order', () => {
    let words = applyTranscriptResult([], { resultId: 'r2', words: [held('', 'U1', 'later', 5000)] }, 1);
    words = applyTranscriptResult(words, { resultId: 'r1', words: [held('', 'U1', 'helo', 1000)] }, 2);
    words = applyTranscriptResult(words, { resultId: 'r1', words: [held('', 'U1', 'hello', 1000)] }, 3);
    assert.deepEqual(
      words.map((word) => [word.resultId, word.text, word.receivedAt]),
      [
        ['r1', 'hello', 3],
        ['r2', 'later', 1],
      ],
    );
  });

  it('removes a result that comes back empty', () => {
    const words = applyTranscriptResult([held('r1', 'U1', 'um', 0)], { resultId: 'r1', words: [] }, 1);
    assert.deepEqual(words, []);
  });
});

describe('captionLines', () => {
  it('groups one speaker until someone else talks or they pause for two seconds', () => {
    const lines = captionLines([
      held('r1', 'U1', 'hello', 0, 10),
      held('r1', 'U1', 'there', 500, 20),
      held('r2', 'U2', 'hi', 1000, 30),
      held('r3', 'U2', 'again', 4000, 40),
    ]);
    assert.deepEqual(lines, [
      { key: 'U1-0', userId: 'U1', text: 'hello there', updatedAt: 20 },
      { key: 'U2-1000', userId: 'U2', text: 'hi', updatedAt: 30 },
      { key: 'U2-4000', userId: 'U2', text: 'again', updatedAt: 40 },
    ]);
  });
});
