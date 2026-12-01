import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFilter, type ApfSettings } from './apf.ts';
import { filterMessage } from './message.ts';
import Config from './config.ts';
import { settings } from './meta.ts';

function settingsWith(overrides: Partial<ApfSettings> = {}): ApfSettings {
  return {
    filterMethod: 'substitute',
    filterProfanity: true,
    terms: '',
    allowlist: '',
    wordMatchMethod: 'exact',
    wordRepeat: false,
    wordSeparators: false,
    defaultSubstitution: 'censored',
    preserveCase: true,
    substitutionMark: false,
    censorCharacter: '*',
    censorFixedLength: 0,
    keepFirstLetter: true,
    keepLastLetter: false,
    ...overrides,
  };
}

function filtered(text: string, overrides: Partial<ApfSettings> = {}): string {
  return buildFilter(settingsWith(overrides)).replaceText(text);
}

test('the built-in wordlist is on by default, like the extension', () => {
  assert.equal(settings.filterProfanity.default, true);
  assert.equal(settings.terms.default, '');
  assert.equal(filtered('what the fuck'), 'what the freak');
  assert.equal(filtered('hell no'), 'heck no');
  assert.equal(filtered('wtf'), 'what');
  assert.equal(filtered('damn it'), 'dang it');
});

test('the built-in wordlist can be turned off', () => {
  for (const filterProfanity of [false, undefined]) {
    const filter = buildFilter(settingsWith({ filterProfanity, terms: 'job' }));
    assert.equal(filter.replaceText('shit job'), 'shit censored');
  }
});

test('repeated characters and separators match like the extension', () => {
  assert.equal(filtered('fuuuuuck'), 'freak');
  assert.equal(filtered('what the f u c k'), 'what the freak');
  assert.equal(filtered('F_U_C_K'), 'FREAK');
  assert.equal(filtered('aaasshole'), 'jerk');
});

test('substitutions preserve the case of the original word', () => {
  assert.equal(filtered('FUCK'), 'FREAK');
  assert.equal(filtered('Shit happens'), 'Crap happens');
  assert.equal(filtered('DAMN'), 'DANG');
});

test('exact-match words leave larger words alone', () => {
  assert.equal(filtered('wtfs'), 'wtfs');
  assert.equal(filtered('class assignment'), 'class assignment');
});

test('custom terms override the same built-in word and support multiple substitutions', () => {
  const filter = buildFilter(settingsWith({ terms: 'hell=nope;;nada' }));
  const out = new Set(['nope', 'nada']);
  for (let i = 0; i < 20; i++) assert.ok(out.has(filter.replaceText('hell')));
});

test('custom terms without a substitution use the default substitution', () => {
  assert.equal(filtered('my job', { terms: 'job, employment' }), 'my censored');
  assert.equal(filtered('darn', { terms: 'darn', defaultSubstitution: 'gosh' }), 'gosh');
});

test('allowlisted words are left alone, including inside partial matches', () => {
  assert.equal(filtered('shit', { allowlist: 'shit, asshole' }), 'shit');
  assert.equal(filtered('nice asshole today', { allowlist: 'shit, asshole' }), 'nice asshole today');
  assert.equal(filtered('damn', { allowlist: 'shit, asshole' }), 'dang');
});

test('censor method masks, keeping the first letter by default', () => {
  assert.equal(filtered('oh shit', { filterMethod: 'censor' }), 'oh s***');
  assert.equal(filtered('my job', { terms: 'job', filterMethod: 'censor' }), 'my j**');
  assert.equal(filtered('FUCK', { filterMethod: 'censor', keepFirstLetter: false }), '****');
  assert.equal(filtered('damn', { filterMethod: 'censor', keepFirstLetter: false, keepLastLetter: true }), '***n');
  assert.equal(filtered('job', { terms: 'job', filterMethod: 'censor', censorCharacter: '#' }), 'j##');
  assert.equal(filtered('job', { terms: 'job', filterMethod: 'censor', censorFixedLength: 5 }), 'j****');
});

test('remove method takes the word and one side of the spacing', () => {
  assert.equal(filtered('this is shit, ok', { filterMethod: 'remove' }), 'this is, ok');
  assert.equal(filtered('hello shit world', { filterMethod: 'remove' }), 'hello world');
  assert.equal(filtered('hello world', { filterMethod: 'remove' }), 'hello world');
});

test('substitution marking wraps substitutions in brackets', () => {
  assert.equal(filtered('damn', { substitutionMark: true }), '[dang]');
});

test('regex terms use the term as a pattern', () => {
  const overrides = { terms: 'sh[iy]t', wordMatchMethod: 'regex' } as Partial<ApfSettings>;
  assert.equal(filtered('shit shyt ship', overrides), 'censored censored ship');
  assert.equal(filtered('Shit', overrides), 'Censored');
});

test('unicode words match without word-boundary support', () => {
  assert.equal(filtered('лапа куче', { terms: 'куче' }), 'лапа censored');
  assert.equal(filtered('куче!', { terms: 'куче' }), 'censored!');
});

test('bad regex terms are skipped instead of breaking the filter', () => {
  const filter = buildFilter(settingsWith({ terms: '[', wordMatchMethod: 'regex' }));
  assert.equal(filter.replaceText('hello'), 'hello');
  assert.equal(filter.wordlists[0]?.skipped.length, 1);
});

test('the built-in wordlist matches the extension word-for-word', () => {
  assert.equal(Object.keys(Config._defaultWords).length, 32);
  assert.deepEqual(Config._defaultWords['fuck'], {
    lists: [],
    matchMethod: 1,
    repeat: 1,
    separators: 1,
    sub: 'freak',
  });
  assert.deepEqual(Config._defaultWords['hell'], {
    lists: [],
    matchMethod: 0,
    repeat: 0,
    separators: 0,
    sub: 'heck',
  });
});

test('Slack messages are filtered across their text fields, copying only on change', () => {
  const filter = buildFilter(settingsWith());
  const msg = {
    ts: '1234.0001',
    text: 'what the fuck',
    attachments: [{ fallback: 'shit happens', title: 'Damn it' }],
  };
  const out = filterMessage(msg, filter);
  assert.deepEqual(out, {
    ts: '1234.0001',
    text: 'what the freak',
    attachments: [{ fallback: 'crap happens', title: 'Dang it' }],
  });
  assert.notEqual(out, msg);

  const clean = { ts: '1234.0002', text: 'all good' };
  assert.equal(filterMessage(clean, filter), clean);
  assert.equal(filterMessage(undefined, filter), undefined);
});
