import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export * from './src/app/bootStyles.ts'; export { installTheme } from './src/app/theme.ts';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Boot',
  define: {
    __SLICK_LOADER__: '"electron"',
    __SLICK_THEMES__: '{"night":{"mode":"dark","css":"night{}"},"plain":{"css":"plain{}"}}',
  },
});

type El = { dataset: Record<string, string>; textContent: string; remove(): void };

function fixture({ stored = {} as Record<string, string>, head = true, bodyClass = '' } = {}) {
  const styles: El[] = [];
  const observers: (() => void)[] = [];
  const headNode = { appendChild: (el: El) => void (styles.includes(el) || styles.push(el)) };
  const classes = new Set(bodyClass.split(' '));
  const document = {
    head: head ? headNode : null,
    body: {
      get className() {
        return [...classes].join(' ');
      },
      classList: { contains: (name: string) => classes.has(name) },
    },
    createElement: (): El => {
      const el: El = {
        dataset: {},
        textContent: '',
        remove: () => void (styles.includes(el) && styles.splice(styles.indexOf(el), 1)),
      };
      return el;
    },
    querySelector: (selector: string) =>
      styles.find((el) => selector === `style[data-slick-style="${el.dataset.slickStyle}"]`) ?? null,
  };
  const saved = new Map<string, string>(
    Object.keys(stored).length ? [['slick:boot-styles', JSON.stringify(stored)]] : [],
  );
  const localStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  };
  class MutationObserver {
    run: () => void;
    constructor(run: () => void) {
      this.run = run;
    }
    observe() {
      observers.push(this.run);
    }
    disconnect() {
      if (observers.includes(this.run)) observers.splice(observers.indexOf(this.run), 1);
    }
  }
  const context = createContext({ document, localStorage, MutationObserver, console });
  runInContext(bundle.outputFiles[0]!.text, context);
  return {
    Boot: context.Boot,
    saved,
    css: () => Object.fromEntries(styles.map((el) => [el.dataset.slickStyle, el.textContent])),
    remembered: () => JSON.parse(saved.get('slick:boot-styles') ?? '{}'),
    mountHead: () => ((document.head = headNode), [...observers].forEach((run) => run())),
    setClass: (name: string) => (classes.clear(), classes.add(name), [...observers].forEach((run) => run())),
  };
}

const theme = (id: string) => ({ theme: id, importedThemes: {}, onConfigChange: () => () => {} });

test('remembered sheets are restored once a head exists', () => {
  const f = fixture({ stored: { theme: 'a{}', user: 'b{}' }, head: false });
  f.Boot.injectBootStyles();
  assert.deepEqual(f.css(), {});
  f.mountHead();
  assert.deepEqual(f.css(), { theme: 'a{}', user: 'b{}' });
});

test('damaged or oversized storage restores nothing', () => {
  const f = fixture();
  f.saved.set('slick:boot-styles', '{oops');
  f.Boot.injectBootStyles();
  assert.deepEqual(f.css(), {});
  f.Boot.rememberBootStyle('user', 'x'.repeat(600 * 1024));
  assert.equal(f.saved.has('slick:boot-styles'), false);
});

test('a restored dark theme stays until Slack says which mode it is in, then follows it', () => {
  const f = fixture({ stored: { theme: 'night{}' } });
  f.Boot.injectBootStyles();
  f.Boot.installTheme(theme('night'));
  assert.deepEqual(f.css(), { theme: 'night{}' });
  f.setClass('sk-client-theme--light');
  assert.deepEqual(f.css(), {});
  assert.deepEqual(f.remembered(), {});
  f.setClass('sk-client-theme--dark');
  assert.deepEqual(f.css(), { theme: 'night{}' });
  assert.deepEqual(f.remembered(), { theme: 'night{}' });
});

test('a theme changed or removed since last launch replaces the restored one', () => {
  for (const [id, expected] of [
    ['plain', { theme: 'plain{}' }],
    ['', {}],
  ] as const) {
    const f = fixture({ stored: { theme: 'old{}' } });
    f.Boot.injectBootStyles();
    f.Boot.installTheme(theme(id));
    assert.deepEqual(f.css(), expected);
    assert.deepEqual(f.remembered(), expected);
  }
});
