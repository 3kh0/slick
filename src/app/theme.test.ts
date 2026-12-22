import assert from 'node:assert/strict';
import { test } from 'node:test';
import { themeToCss } from './theme.ts';
import { importedThemes, parseThemeJson, resolveThemeCss } from '../shared/themes.ts';
import { readFileSync } from 'node:fs';

const selector = ':root,html,body,.sk-client-theme--dark,.sk-client-theme--light';

test('themeToCss converts palette and sidebar variables and lets vars win', () => {
  const css = themeToCss({
    palette: { aubergine: { 0: '1,2,3', 10: '4,5,6' } },
    sidebar: { 'nav-bg': '#111' },
    vars: {
      '--dt_color-plt-aubergine-0': '#override',
      '--custom': 42,
    },
  });

  assert.equal(
    css,
    `${selector}{--dt_color-plt-aubergine-0:#override !important;--dt_color-plt-aubergine-10:4,5,6 !important;--p-team_sidebar__nav-bg:#111 !important;--custom:42 !important}\n`,
  );
});

test('themeToCss appends CSS arrays verbatim with newlines', () => {
  assert.equal(themeToCss({ css: ['body{color:red}', '.foo{display:none}'] }), 'body{color:red}\n.foo{display:none}');
});

test('themeToCss accepts a CSS string and empty themes', () => {
  assert.equal(themeToCss({ css: 'body { color: red; }' }), 'body { color: red; }');
  assert.equal(themeToCss({}), '');
});

test('themeToCss preserves hostile variable keys because themes already accept arbitrary CSS', () => {
  assert.equal(themeToCss({ vars: { '--accent;color': 'red' } }), `${selector}{--accent;color:red !important}\n`);
});

test('themeToCss preserves hostile variable values because themes already accept arbitrary CSS', () => {
  assert.equal(
    themeToCss({ vars: { '--accent': 'red;}body{display:none}/*' } }),
    `${selector}{--accent:red;}body{display:none}/* !important}\n`,
  );
});

test('imported built-in JSON produces identical CSS and preserves its name', () => {
  const text = readFileSync(new URL('../../themes/catppuccin-mocha.json', import.meta.url), 'utf8');
  const theme = parseThemeJson(text, 'theme.json');
  assert.equal(theme.name, 'Catppuccin Mocha');
  assert.equal(themeToCss(theme), themeToCss(JSON.parse(text)));
});

test('theme imports reject malformed field shapes before CSS conversion', () => {
  for (const value of [
    null,
    [],
    {},
    { name: 'Metadata only' },
    { palette: { red: null } },
    { palette: { red: [] } },
    { sidebar: 'bad' },
    { vars: { '--x': {} } },
    { css: [42] },
    { css: null },
    { css: {}, name: 42 },
    { vars: {}, description: false },
    { vars: {}, mode: 'sepia' },
  ]) {
    assert.throws(() => parseThemeJson(JSON.stringify(value), 'invalid.json'), /Expected a Slick theme/);
  }
  assert.throws(() => parseThemeJson('body { color: red; }', 'style.css'), /not valid JSON/);
});

test('theme imports support filename fallback and ignore invalid saved entries', () => {
  const theme = parseThemeJson('{"name":" ","vars":{"--accent":"#abc"}}', 'catppuccin-latte.json');
  assert.equal(theme.name, 'catppuccin-latte');
  assert.deepEqual(importedThemes({ 'imported:one': theme, 'imported:bad': { palette: null }, amoled: theme }), {
    'imported:one': theme,
  });
  assert.deepEqual(importedThemes(null), {});
});

test('resolveThemeCss handles built-in, renamed, imported, custom, and invalid themes', () => {
  const builtin = {
    'catppuccin-mocha': { mode: 'dark' as const, vars: { '--bg': '#1e1e2e' } },
    nord: { css: 'body{background:#2e3440}' },
  };
  assert.deepEqual(resolveThemeCss({ theme: 'ultraviolet' }, builtin), {
    css: `${selector}{--bg:#1e1e2e !important}\n`,
    mode: 'dark',
  });
  assert.deepEqual(resolveThemeCss({ theme: 'nord' }, builtin), { css: 'body{background:#2e3440}' });
  assert.deepEqual(
    resolveThemeCss({ theme: 'imported:custom', importedThemes: { 'imported:custom': { css: 'body{}' } } }, builtin),
    { css: 'body{}' },
  );
  assert.equal(resolveThemeCss({ theme: 'custom' }, builtin), null);
  assert.equal(resolveThemeCss({ theme: '' }, builtin), null);
  assert.equal(resolveThemeCss({ theme: 'missing' }, builtin), null);
  assert.equal(resolveThemeCss(null, builtin), null);
});

test('theme animation is opt-in, defaults to Off, and honors reduced motion', () => {
  const theme = { css: 'body{}', animatedCss: ['@keyframes stripes{}', '.stripes{}'] };
  assert.equal(themeToCss(theme), 'body{}');
  assert.equal(themeToCss(theme, 0), 'body{}');
  assert.equal(themeToCss(theme, '50'), 'body{}');
  assert.equal(themeToCss({ css: 'body{}' }, 50), 'body{}');
  assert.equal(themeToCss(theme, -2), 'body{}');
  assert.match(themeToCss(theme, 50), /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(themeToCss(theme, 50), /--slick-theme-animation-duration:437\.5ms/);
  assert.match(themeToCss(theme, 25), /--slick-theme-animation-duration:875ms/);
  assert.equal(themeToCss(theme, 51), themeToCss(theme, 50));
  assert.deepEqual(resolveThemeCss({ theme: 'example', themeAnimationSpeed: 25 }, { example: theme }), {
    css: themeToCss(theme, 25),
  });
  assert.throws(() => parseThemeJson('{"css":"body{}","animatedCss":[25]}', 'bad.json'), /Expected a Slick theme/);
});
