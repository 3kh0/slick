import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyTranscriptResult,
  captionLines,
  captionRuns,
  overlayLines,
  partialWords,
  transcriptionStatusFrom,
  transcriptResultFrom,
  type HeldCaptionWord,
} from '../captions.ts';

const userIdOf = ({ externalUserId }: { externalUserId: string }) => /U[A-Z0-9]+/.exec(externalUserId)?.[0] ?? null;

function item(type: string, content: string, startTimeMs: number, endTimeMs: number, externalUserId = 'T1-UALICE') {
  return { type, content, startTimeMs, endTimeMs, attendee: { attendeeId: 'a', externalUserId } };
}

function event(resultId: string, items: unknown[], extra: Record<string, unknown> = {}) {
  return {
    results: [{ resultId, isPartial: true, startTimeMs: 0, endTimeMs: 0, alternatives: [{ items }], ...extra }],
  };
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
      isPartial: true,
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
    assert.deepEqual(result, { resultId: 'r1', isPartial: true, words: [] });
  });

  it('fills in a missing end time with the current time', () => {
    const result = transcriptResultFrom(event('r1', [item('pronunciation', 'now', 900, 0)]), userIdOf, 5000);
    assert.equal(result?.words[0].endMs, 5000);
  });

  it('carries whether Chime may still change the result, and the language it heard', () => {
    const final = transcriptResultFrom(
      event('r1', [item('pronunciation', 'done', 0, 10)], { isPartial: false, languageCode: 'de-DE' }),
      userIdOf,
    );
    assert.equal(final?.isPartial, false);
    assert.equal(final?.languageCode, 'de-DE');
    const unflagged = transcriptResultFrom(event('r2', [], { isPartial: undefined }), userIdOf);
    assert.equal(unflagged?.isPartial, false);
  });

  it('ignores status events and malformed results', () => {
    assert.equal(transcriptResultFrom({ type: 'started', eventTimeMs: 1 }, userIdOf), null);
    assert.equal(transcriptResultFrom({ results: [] }, userIdOf), null);
    assert.equal(transcriptResultFrom(null, userIdOf), null);
  });
});

function held(
  resultId: string,
  userId: string,
  text: string,
  startMs: number,
  receivedAt = 0,
  partial = false,
): HeldCaptionWord {
  return { resultId, userId, text, startMs, endMs: startMs + 300, receivedAt, partial };
}

const result = (resultId: string, words: HeldCaptionWord[], isPartial = false) => ({ resultId, isPartial, words });

describe('applyTranscriptResult', () => {
  it('replaces an earlier version of the same result and keeps words in spoken order', () => {
    let words = applyTranscriptResult([], result('r2', [held('', 'U1', 'later', 5000)]), 1);
    words = applyTranscriptResult(words, result('r1', [held('', 'U1', 'helo', 1000)], true), 2);
    assert.deepEqual(
      partialWords(words).map((word) => word.text),
      ['helo'],
    );
    words = applyTranscriptResult(words, result('r1', [held('', 'U1', 'hello', 1000)]), 3);
    assert.deepEqual(
      words.map((word) => [word.resultId, word.text, word.receivedAt, word.partial]),
      [
        ['r1', 'hello', 3, false],
        ['r2', 'later', 1, false],
      ],
    );
    assert.deepEqual(partialWords(words), []);
  });

  it('removes a result that comes back empty', () => {
    const words = applyTranscriptResult([held('r1', 'U1', 'um', 0)], result('r1', []), 1);
    assert.deepEqual(words, []);
  });
});

describe('captionLines', () => {
  it('groups one speaker until someone else talks or they pause for two seconds', () => {
    const lines = captionLines([
      held('r1', 'U1', 'hello', 0, 10),
      held('r1', 'U1', 'there', 500, 20),
      held('r2', 'U2', 'hi', 1000, 30),
      held('r3', 'U2', 'again', 4000, 40, true),
    ]);
    const final = (text: string) => ({ text, partial: false });
    assert.deepEqual(lines, [
      { key: 'U1-0', userId: 'U1', words: [final('hello'), final('there')], startMs: 0, updatedAt: 20 },
      { key: 'U2-1000', userId: 'U2', words: [final('hi')], startMs: 1000, updatedAt: 30 },
      { key: 'U2-4000', userId: 'U2', words: [{ text: 'again', partial: true }], startMs: 4000, updatedAt: 40 },
    ]);
  });
});

describe('overlayLines', () => {
  it('keeps the newest lines said since captions were turned on, however long ago', () => {
    const words = [
      held('r0', 'U1', 'before', 0, 5),
      held('r1', 'U1', 'one', 10_000, 20),
      held('r2', 'U2', 'two', 11_000, 30),
      held('r3', 'U1', 'three', 12_000, 40),
      held('r4', 'U2', 'four', 13_000, 50, true),
    ];
    const text = (lines: ReturnType<typeof overlayLines>) =>
      lines.map((line) => line.words.map((word) => word.text).join(' '));
    assert.deepEqual(text(overlayLines(words, 10)), ['two', 'three', 'four']);
    assert.deepEqual(text(overlayLines(words, 10, 10)), ['one', 'two', 'three', 'four']);
    assert.equal(overlayLines(words, 10).at(-1)?.words[0].partial, true);
  });
});

describe('transcriptionStatusFrom', () => {
  it('reads the state and the configured language', () => {
    const configuration = JSON.stringify({ EngineTranscribeSettings: { LanguageCode: 'en-GB' } });
    assert.deepEqual(
      transcriptionStatusFrom({ type: 'started', eventTimeMs: 1, transcriptionConfiguration: configuration }),
      { state: 'started', languageCode: 'en-GB', message: '' },
    );
    assert.deepEqual(transcriptionStatusFrom({ type: 'failed', transcriptionConfiguration: '{', message: 'Nope' }), {
      state: 'failed',
      languageCode: null,
      message: 'Nope',
    });
  });

  it('ignores results and unknown states', () => {
    assert.equal(transcriptionStatusFrom({ results: [] }), null);
    assert.equal(transcriptionStatusFrom({ type: 'paused' }), null);
    assert.equal(transcriptionStatusFrom(null), null);
  });
});

const lineWords = (...list: [string, boolean][]) => list.map(([text, partial]) => ({ text, partial }));

describe('captionRuns', () => {
  it('underlines only the word being said', () => {
    assert.deepEqual(captionRuns(lineWords(['so', false], ['we', true], ['should', true])), [
      { text: 'so we', partial: false },
      { text: 'should', partial: true },
    ]);
  });

  it('underlines nothing once the line is finished', () => {
    assert.deepEqual(captionRuns(lineWords(['all', false], ['done', false])), [{ text: 'all done', partial: false }]);
  });
});
