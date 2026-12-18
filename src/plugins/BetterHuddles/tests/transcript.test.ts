import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CaptionLine } from '../captions.ts';
import {
  decodeChunk,
  decodeEntry,
  encodeEntry,
  eventSentence,
  highlightParts,
  parseMeta,
  speechEntries,
  transcriptChunkKey,
  transcriptChunkPrefix,
  transcriptFileName,
  transcriptMetaKey,
  transcriptText,
  transcriptView,
  type EventEntry,
  type SpeechEntry,
  type TranscriptEntry,
} from '../transcript.ts';

const speech = (id: string, userId: string, text: string, at: number): SpeechEntry => ({
  kind: 'speech',
  id,
  userId,
  text,
  at,
  endAt: at + 500,
});
const event = (id: string, type: EventEntry['type'], at: number, userId = '', detail = ''): EventEntry => ({
  kind: 'event',
  id,
  type,
  at,
  userId,
  detail,
});
const sameDay = () => 'day';

describe('speechEntries', () => {
  it('splits a final result into one entry per run of the same speaker', () => {
    const entries = speechEntries({
      resultId: 'r1',
      isPartial: false,
      words: [
        { userId: 'U1', text: 'Hi', startMs: 100, endMs: 200 },
        { userId: 'U1', text: 'there.', startMs: 210, endMs: 400 },
        { userId: 'U2', text: 'Hey!', startMs: 500, endMs: 700 },
      ],
    });
    assert.deepEqual(entries, [
      { kind: 'speech', id: 'r1:0', userId: 'U1', text: 'Hi there.', at: 100, endAt: 400 },
      { kind: 'speech', id: 'r1:1', userId: 'U2', text: 'Hey!', at: 500, endAt: 700 },
    ]);
  });
});

describe('stored transcripts', () => {
  it('round-trips entries through their compact stored form', () => {
    const entries: TranscriptEntry[] = [
      speech('r1:0', 'U1', 'Hello', 1000),
      event('e1', 'topic-changed', 2000, 'U1', 'Planning'),
    ];
    const stored = JSON.parse(JSON.stringify({ v: 1, entries: entries.map(encodeEntry) }));
    assert.deepEqual(stored.entries[0], ['s', 'r1:0', 'U1', 'Hello', 1000, 1500]);
    assert.deepEqual(decodeChunk(stored), entries);
  });

  it('skips entries it can’t read instead of losing the chunk', () => {
    const chunk = {
      v: 1,
      entries: [['s', 'r1:0', 'U1', 'ok', 1, 2], ['e', 'e1', 'exploded', 1, '', ''], ['s', 'r2:0', 'U1'], 'junk'],
    };
    assert.deepEqual(
      decodeChunk(chunk).map((entry) => entry.id),
      ['r1:0'],
    );
    assert.deepEqual(decodeChunk(null), []);
    assert.equal(decodeEntry(['x']), null);
  });

  it('keys a huddle’s chunks under its meta key, per visit', () => {
    assert.equal(transcriptMetaKey('R0/1'), 'transcript:R0_1');
    assert.equal(transcriptChunkKey('R1', 'abc', 3), 'transcript:R1:abc-0003');
    assert.ok(transcriptChunkKey('R1', 'abc', 3).startsWith(transcriptChunkPrefix('R1')));
    assert.ok(!transcriptChunkKey('R12', 'abc', 0).startsWith(transcriptChunkPrefix('R1')));
  });

  it('reads meta, rejecting other formats', () => {
    assert.deepEqual(parseMeta({ v: 1, roomId: 'R1', channelId: 'C1', startedAt: 5 }), {
      v: 1,
      roomId: 'R1',
      channelId: 'C1',
      startedAt: 5,
      updatedAt: 5,
    });
    assert.equal(parseMeta({ v: 2, roomId: 'R1', startedAt: 5 }), null);
    assert.equal(parseMeta(null), null);
  });
});

describe('eventSentence', () => {
  const nameOf = (userId: string) => (userId === 'U1' ? 'Ada' : userId);
  it('words events about someone and about the huddle', () => {
    assert.equal(eventSentence(event('e', 'joined', 0, 'U1'), nameOf), 'Ada joined the huddle');
    assert.equal(
      eventSentence(event('e', 'screen-share-started', 0, 'U1'), nameOf),
      'Ada started sharing their screen',
    );
    assert.equal(
      eventSentence(event('e', 'captions-started', 0, '', 'en-US'), nameOf),
      'Captions started in American English',
    );
    assert.equal(
      eventSentence(event('e', 'language-changed', 0, '', 'de-DE'), nameOf),
      'Caption language changed to German (Germany)',
    );
    assert.equal(eventSentence(event('e', 'captions-stopped', 0), nameOf), 'Captions stopped');
    assert.equal(eventSentence(event('e', 'topic-changed', 0, 'U1', 'Q4'), nameOf), 'Ada changed the topic to “Q4”');
  });
});

describe('transcriptView', () => {
  const live = (userId: string, startMs: number, words: [string, boolean][]): CaptionLine => ({
    key: `${userId}-${startMs}`,
    userId,
    startMs,
    updatedAt: startMs,
    words: words.map(([text, partial]) => ({ text, partial })),
  });

  it('groups consecutive lines from one speaker under one header, broken by events and other speakers', () => {
    const { rows } = transcriptView(
      [
        speech('a', 'U1', 'one', 1000),
        speech('b', 'U1', 'two', 2000),
        event('e1', 'joined', 2500, 'U3'),
        speech('c', 'U1', 'three', 3000),
        speech('d', 'U2', 'four', 4000),
        speech('e', 'U2', 'much later', 4000 + 6 * 60_000),
      ],
      [],
      { dayOf: sameDay },
    );
    assert.deepEqual(
      rows.map((row) =>
        row.kind === 'speaker' ? `${row.userId}: ${row.lines.map((line) => line.words[0].text).join(' / ')}` : row.kind,
      ),
      ['U1: one / two', 'event', 'U1: three', 'U2: four', 'U2: much later'],
    );
  });

  it('adds what’s still being said after the recorded lines, marked partial', () => {
    const { rows } = transcriptView(
      [speech('a', 'U1', 'Done.', 1000)],
      [
        live('U1', 1500, [
          ['and', false],
          ['then', true],
        ]),
      ],
      { dayOf: sameDay },
    );
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.equal(row.kind, 'speaker');
    if (row.kind !== 'speaker') return;
    assert.deepEqual(
      row.lines.map((line) => line.partial),
      [false, true],
    );
    assert.deepEqual(row.lines[1].words[1], { text: 'then', partial: true });
  });

  it('marks a new day', () => {
    const { rows } = transcriptView([speech('a', 'U1', 'late', 1000), speech('b', 'U1', 'early', 2000)], [], {
      dayOf: (ms) => (ms < 1500 ? 'mon' : 'tue'),
    });
    assert.deepEqual(
      rows.map((row) => row.kind),
      ['speaker', 'day', 'speaker'],
    );
  });

  it('searches lines and events, keeping the line either side as context', () => {
    const entries = [
      speech('a', 'U1', 'intro', 1000),
      speech('b', 'U1', 'before', 2000),
      speech('c', 'U2', 'the Budget is set', 3000),
      speech('d', 'U1', 'after', 4000),
      speech('e', 'U1', 'unrelated', 5000),
      speech('f', 'U1', 'more unrelated', 6000),
      speech('g', 'U2', 'budget again', 7000),
      event('h', 'hand-raised', 7500, 'U1'),
    ];
    const view = transcriptView(entries, [], { query: ' budget', dayOf: sameDay });
    assert.equal(view.matches, 2);
    const shown = view.rows.map((row) =>
      row.kind === 'speaker'
        ? row.lines.map((line) => `${line.words[0].text}${line.match ? '*' : ''}`).join(' / ')
        : row.kind,
    );
    assert.deepEqual(shown, ['before', 'the Budget is set*', 'after', 'gap', 'more unrelated', 'budget again*']);
    assert.equal(transcriptView(entries, [], { query: 'raised', dayOf: sameDay }).matches, 1);
  });

  it('finds context past events, and leaves out only the events', () => {
    const view = transcriptView(
      [
        speech('a', 'U1', 'question', 1000),
        event('b', 'hand-raised', 1500, 'U2'),
        speech('c', 'U2', 'the answer', 2000),
        event('d', 'hand-lowered', 2500, 'U2'),
        speech('e', 'U2', 'and more', 3000),
      ],
      [],
      { query: 'answer', dayOf: sameDay },
    );
    assert.deepEqual(
      view.rows.map((row) =>
        row.kind === 'speaker' ? `${row.userId}: ${row.lines.map((line) => line.words[0].text).join(' / ')}` : row.kind,
      ),
      ['U1: question', 'U2: the answer / and more'],
    );
  });
});

describe('highlightParts', () => {
  it('splits text around every case-insensitive match', () => {
    assert.deepEqual(highlightParts('Go go GO!', 'go'), [
      { text: 'Go', match: true },
      { text: ' ', match: false },
      { text: 'go', match: true },
      { text: ' ', match: false },
      { text: 'GO', match: true },
      { text: '!', match: false },
    ]);
    assert.deepEqual(highlightParts('plain', '  '), [{ text: 'plain', match: false }]);
  });
});

describe('transcriptText', () => {
  it('writes a header, then every caption and event with its time, under each day', () => {
    const text = transcriptText(
      [
        event('e1', 'joined', 1000, 'U1'),
        speech('b', 'U2', 'Morning.', 3000),
        speech('a', 'U1', 'Hi all.', 2000),
        event('e2', 'left', 90_000_000, 'U2'),
      ],
      {
        title: 'Huddle in #general',
        nameOf: (userId) => ({ U1: 'Ada', U2: 'Grace' })[userId] ?? userId,
        time: (ms) => `t${ms}`,
        date: (ms) => (ms < 86_400_000 ? 'Day 1' : 'Day 2'),
        exportedAt: 100_000_000,
      },
    );
    assert.equal(
      text,
      [
        'Huddle in #general',
        'Exported Day 2 at t100000000',
        '',
        'Day 1',
        '[t1000] Ada joined the huddle',
        '[t2000] Ada: Hi all.',
        '[t3000] Grace: Morning.',
        '',
        'Day 2',
        '[t90000000] Grace left the huddle',
        '',
      ].join('\n'),
    );
  });
});

describe('transcriptFileName', () => {
  it('names the file after the conversation and when the huddle started, without unsafe characters', () => {
    const start = new Date(2026, 11, 18, 9, 5).getTime();
    assert.equal(transcriptFileName('#general', start), 'Huddle transcript - general - 2026-12-18 09.05.txt');
    assert.equal(transcriptFileName('a/b:c', start), 'Huddle transcript - abc - 2026-12-18 09.05.txt');
    assert.equal(transcriptFileName('', start), 'Huddle transcript - 2026-12-18 09.05.txt');
  });
});
