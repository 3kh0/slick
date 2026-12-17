import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLocalePatches, isSupportedLocale, slackLocaleFrom } from './locale.ts';

function patch(locale: string | undefined, options?: { numbers?: boolean; navigator?: boolean }) {
  return applyLocalePatches(() => ({
    locale,
    numbers: options?.numbers ?? true,
    navigator: options?.navigator ?? true,
  }));
}

test('isSupportedLocale: accepts real tags, rejects junk', () => {
  assert.equal(isSupportedLocale('es-ES'), true);
  assert.equal(isSupportedLocale('de-DE'), true);
  assert.equal(isSupportedLocale('garbage!'), false);
  assert.equal(isSupportedLocale(''), false);
  assert.equal(isSupportedLocale(undefined), false);
  assert.equal(isSupportedLocale(42), false);
});

test('slackLocaleFrom: reads the boot preference, drops anything else', () => {
  assert.equal(slackLocaleFrom({ prefs: { locale: 'de-DE' } }), 'de-DE');
  assert.equal(slackLocaleFrom({ prefs: { locale: 'garbage!' } }), undefined);
  assert.equal(slackLocaleFrom({ prefs: {} }), undefined);
  assert.equal(slackLocaleFrom(undefined), undefined);
  assert.equal(slackLocaleFrom(null), undefined);
});

test('relative time: LastSeen-style calls follow the Slack language, not the OS', () => {
  const before = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-42, 'minute');
  const undo = patch('es-ES');
  try {
    const after = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-42, 'minute');
    assert.equal(after, 'hace 42 minutos');
    assert.notEqual(after, before);
  } finally {
    undo();
  }
});

test('missing and nullish locales resolve to the Slack language', () => {
  const undo = patch('es-ES');
  try {
    assert.equal(new Intl.DateTimeFormat().resolvedOptions().locale, 'es-ES');
    assert.equal(new Intl.DateTimeFormat(undefined).resolvedOptions().locale, 'es-ES');
    assert.equal(new Date(0).toLocaleDateString(undefined, { month: 'long' }), 'enero');
    assert.equal(new Date(0).toLocaleString(), new Date(0).toLocaleString('es-ES'));
  } finally {
    undo();
  }
});

test('explicit locales are respected', () => {
  const undo = patch('es-ES');
  try {
    assert.equal(new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(new Date(0)), 'janvier');
    assert.equal(new Date(0).toLocaleDateString('fr-FR', { month: 'long' }), 'janvier');
    // The lib types forbid `undefined` inside a locale array, though the runtime accepts it.
    const locales = ['fr-FR', undefined] as unknown as Intl.LocalesArgument;
    assert.equal(new Intl.DateTimeFormat(locales).resolvedOptions().locale, 'fr-FR');
  } finally {
    undo();
  }
});

test('arrays: nullish entries get the Slack language, real ones stay', () => {
  const undo = patch('es-ES');
  try {
    const locales = [undefined, 'en-US'] as unknown as Intl.LocalesArgument;
    assert.equal(new Intl.DateTimeFormat(locales).resolvedOptions().locale, 'es-ES');
  } finally {
    undo();
  }
});

test("time zones stay the computer's", () => {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const undo = patch('es-ES');
  try {
    assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, zone);
  } finally {
    undo();
  }
});

test('numbers: follow the Slack language when on, keep the OS one when off', () => {
  const plainFormat = new Intl.NumberFormat(undefined).format(1234.5);
  const plainCall = (1234.5).toLocaleString();

  let undo = patch('de-DE', { numbers: true });
  try {
    assert.equal(new Intl.NumberFormat(undefined).format(1234.5), '1.234,5');
    assert.equal((1234.5).toLocaleString(), '1.234,5');
  } finally {
    undo();
  }

  undo = patch('de-DE', { numbers: false });
  try {
    assert.equal(new Intl.NumberFormat(undefined).format(1234.5), plainFormat);
    assert.equal((1234.5).toLocaleString(), plainCall);
  } finally {
    undo();
  }
});

test('collation: Swedish sorting puts ä after z, English does not', () => {
  const english = 'ä'.localeCompare('z', undefined);
  const undo = patch('sv-SE');
  try {
    assert.ok(english < 0, 'English collation treats ä as a');
    assert.ok('ä'.localeCompare('z', undefined) > 0, 'Swedish collation sorts ä after z');
  } finally {
    undo();
  }
});

test('navigator reports the Slack language while on, the system one when off', () => {
  const systemLanguage = navigator.language;
  const systemLanguages = [...(navigator.languages ?? [])];

  let undo = patch('es-ES', { navigator: true });
  try {
    assert.equal(navigator.language, 'es-ES');
    assert.equal(navigator.languages[0], 'es-ES');
    assert.deepEqual(
      [...navigator.languages].slice(1),
      systemLanguages.filter((each) => each !== 'es-ES'),
    );
  } finally {
    undo();
  }
  assert.equal(navigator.language, systemLanguage, 'undo restores the system language');
  assert.deepEqual([...(navigator.languages ?? [])], systemLanguages, 'undo restores the system languages');

  undo = patch('es-ES', { navigator: false });
  try {
    assert.equal(navigator.language, systemLanguage);
  } finally {
    undo();
  }
});

test('policy is read live, and an unknown locale lets the system one stand', () => {
  const system = new Intl.DateTimeFormat().resolvedOptions().locale;
  const plain = new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(0));
  let tag: string | undefined = 'es-ES';
  const undo = applyLocalePatches(() => ({ locale: tag, numbers: true, navigator: true }));
  try {
    assert.equal(new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(0)), 'enero');
    tag = 'fr-FR';
    assert.equal(new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(0)), 'janvier');
    tag = 'garbage!';
    assert.equal(new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(0)), plain);
    assert.equal(new Intl.DateTimeFormat(undefined).resolvedOptions().locale, system);
  } finally {
    undo();
  }
});

test('undo restores the originals, and statics keep working while patched', () => {
  const DateTimeFormat = Intl.DateTimeFormat;
  const toLocaleString = Date.prototype.toLocaleString;
  const before = new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(0));

  const undo = patch('es-ES');
  try {
    assert.equal(typeof Intl.DateTimeFormat.supportedLocalesOf, 'function');
    assert.deepEqual(Intl.DateTimeFormat.supportedLocalesOf(['fr-FR', 'es-ES']), ['fr-FR', 'es-ES']);
    assert.ok(new Intl.DateTimeFormat() instanceof Intl.DateTimeFormat);
  } finally {
    undo();
  }

  assert.equal(Intl.DateTimeFormat, DateTimeFormat);
  assert.equal(Date.prototype.toLocaleString, toLocaleString);
  assert.equal(new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(0)), before);
});
