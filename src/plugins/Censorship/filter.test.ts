import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFilter, type ApfSettings } from './apf.ts';
import { filterMessage, filterString } from './message.ts';
import Config from './config.ts';
import { settings } from './meta.ts';

function settingsWith(overrides: Partial<ApfSettings> = {}): ApfSettings {
  return {
    filterProfanity: true,
    terms: '',
    style: 'substitute',
    replacement: 'censored',
    keepFirstLetter: false,
    keepLastLetter: false,
    censorFixedLength: 0,
    preserveCase: true,
    substitutionMark: false,
    allowlist: '',
    wordMatchMethod: 'exact',
    wordRepeat: false,
    wordSeparators: false,
    ...overrides,
  };
}

function filtered(text: string, overrides: Partial<ApfSettings> = {}): string {
  return buildFilter(settingsWith(overrides)).replaceText(text);
}

test('the defaults match the old Censorship settings', () => {
  assert.equal(settings.filterProfanity.default, false);
  assert.equal(settings.terms.default, 'job, employment');
  assert.equal(settings.style.default, 'stars');
  assert.equal(settings.replacement.default, 'uwu');
  assert.equal(settings.keepFirstLetter.default, false);
  const defaults = Object.fromEntries(
    Object.entries(settings).map(([key, setting]) => [key, setting.default]),
  ) as unknown as ApfSettings;
  assert.equal(buildFilter(defaults).replaceText('shit job, employment'), 'shit ***, **********');
});

test('substitute style uses the built-in substitutions', () => {
  assert.equal(filtered('what the fuck'), 'what the freak');
  assert.equal(filtered('hell no'), 'heck no');
  assert.equal(filtered('wtf'), 'what');
  assert.equal(filtered('damn it'), 'dang it');
});

test('the built-in wordlist can be turned off', () => {
  for (const filterProfanity of [false, undefined as unknown as boolean]) {
    const filter = buildFilter(settingsWith({ filterProfanity, terms: 'job' }));
    assert.equal(filter.replaceText('shit job'), 'shit censored');
  }
});

test('mask styles keep their old characters and letters', () => {
  const job = { terms: 'job', filterProfanity: false };
  assert.equal(filtered('my job', { ...job, style: 'stars' }), 'my ***');
  assert.equal(filtered('my job', { ...job, style: 'hashtags' }), 'my ###');
  assert.equal(filtered('my job', { ...job, style: 'blocks' }), 'my ███');
  assert.equal(filtered('Job', { ...job, style: 'stars' }), '***');
  assert.equal(filtered('job', { ...job, style: 'stars', keepFirstLetter: true }), 'j**');
  assert.equal(filtered('job', { ...job, style: 'stars', keepLastLetter: true }), '**b');
  assert.equal(filtered('job', { ...job, style: 'stars', keepFirstLetter: true, keepLastLetter: true }), 'j*b');
  assert.equal(filtered('job', { ...job, style: 'stars', censorFixedLength: 5 }), '*****');
  assert.equal(filtered('jobless', { ...job, style: 'stars' }), 'jobless');
  assert.equal(filtered('oh shit', { style: 'stars' }), 'oh ****');
});

test('custom style puts the replacement in verbatim for every match', () => {
  const custom = { style: 'custom', replacement: 'UwU', terms: 'job' };
  assert.equal(filtered('shit happens at this job', custom), 'UwU happens at this UwU');
  assert.equal(filtered('FUCK', custom), 'UwU');
  assert.equal(filtered('hell', { ...custom, terms: 'hell=nope' }), 'UwU');
  assert.equal(filtered('job', { ...custom, replacement: '' }), 'uwu');
});

test('unknown styles fall back to stars', () => {
  assert.equal(filtered('job', { style: 'bogus', terms: 'job' }), '***');
});

test('the built-in allowlist keeps innocent words that partial matches hit', () => {
  for (const word of ['Scunthorpe', 'shiitake', 'Shiites', 'inspissated', 'Washita']) {
    assert.equal(filtered(word), word);
    assert.equal(filtered(word, { style: 'stars' }), word);
  }
  assert.equal(filtered('motherfucker'), 'motherfreaker');
  assert.equal(filtered('bullshitting'), 'bullcraping');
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
  assert.equal(filtered('darn', { terms: 'darn', replacement: 'gosh' }), 'gosh');
});

test('allowlisted words are left alone, including inside partial matches', () => {
  assert.equal(filtered('shit', { allowlist: 'shit, asshole' }), 'shit');
  assert.equal(filtered('nice asshole today', { allowlist: 'shit, asshole' }), 'nice asshole today');
  assert.equal(filtered('damn', { allowlist: 'shit, asshole' }), 'dang');
});

test('remove method takes the word and one side of the spacing', () => {
  assert.equal(filtered('this is shit, ok', { style: 'remove' }), 'this is, ok');
  assert.equal(filtered('hello shit world', { style: 'remove' }), 'hello world');
  assert.equal(filtered('hello world', { style: 'remove' }), 'hello world');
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

test('mrkdwn links, mentions and emoji codes keep their targets and codes', () => {
  const filter = buildFilter(settingsWith());
  const link = 'see <https://example.com/shit|this shit> :shit: <@U123> damn';
  assert.equal(filterString(link, filter), 'see <https://example.com/shit|this crap> :shit: <@U123> dang');
  assert.equal(filterString('<https://shit.example>', filter), '<https://shit.example>');
  assert.equal(filterString('at 10:30 shit', filter), 'at 10:30 crap');
  assert.equal(filterMessage({ text: ':shit:' }, filter)?.text, ':shit:');
});

test('a word with several substitutions always gets the same one', () => {
  const pick = (overrides: Partial<ApfSettings>) => buildFilter(settingsWith(overrides)).replaceText('hell');
  const first = pick({ terms: 'hell=nope;;nada;;nah' });
  for (let i = 0; i < 20; i++) assert.equal(pick({ terms: 'hell=nope;;nada;;nah' }), first);
  assert.equal(buildFilter(settingsWith({ terms: 'hell=nope;;nada;;nah' })).replaceText('HELL'), first.toUpperCase());
});

test('multi-word terms match any spacing and keep their spaces when masked', () => {
  const terms = { terms: 'job interview', filterProfanity: false, style: 'stars' };
  assert.equal(filtered('big job interview!', terms), 'big *** *********!');
  assert.equal(filtered('job   interview', terms), '***   *********');
  assert.equal(filtered('job\ninterview', terms), '***\n*********');
  assert.equal(filtered('job interview', { ...terms, keepFirstLetter: true, keepLastLetter: true }), 'j** ********w');
  assert.equal(filtered('job interview', { ...terms, censorFixedLength: 4 }), '****');
  assert.equal(filtered('job   interview', { ...terms, style: 'substitute', replacement: 'nope' }), 'nope');
  assert.equal(filtered('job  interview', { ...terms, wordRepeat: true }), '***  *********');
  assert.equal(filtered('f u c k', { style: 'stars' }), '*******');
});

test('masks never break on matches shorter than the kept letters', () => {
  const both = { terms: 'x', filterProfanity: false, style: 'stars', keepFirstLetter: true, keepLastLetter: true };
  assert.equal(filtered('x marks', both), 'x marks');
  assert.equal(filtered('x', { ...both, keepLastLetter: false, censorFixedLength: 1 }), 'x');
  assert.equal(filtered('job', { ...both, terms: 'job', censorFixedLength: 1 }), 'j');
});
