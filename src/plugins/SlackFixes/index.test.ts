import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  jsx: 'transform',
});
const { default: SlackFixes } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

test('quotes are only forced on for previews inside the message hover card', (t) => {
  let contextValue = false;
  const original = (globalThis as any).React;
  (globalThis as any).React = {
    createContext: () => ({ Provider: 'Provider' }),
    useContext: () => contextValue,
    createElement: (type: unknown, props: any, ...children: unknown[]) => ({ type, props: { ...props, children } }),
  };
  t.after(() => ((globalThis as any).React = original));

  const patches = new Map<string, (component: unknown) => (props: any) => any>();
  const start = (config: Record<string, unknown>) => {
    const plugin = new SlackFixes();
    Object.defineProperty(plugin, 'config', { value: config });
    Object.defineProperty(plugin, 'api', {
      value: { patchComponent: (name: string, replacer: any) => patches.set(name, replacer) },
    });
    plugin.start();
  };

  start({ hoverQuotes: false });
  assert.equal(patches.size, 0);
  start({ hoverQuotes: true });

  const card = patches.get('MessageHoverCard')!('Card')({ permalink: 'p' });
  assert.equal(card.type, 'Provider');
  assert.equal(card.props.value, true);
  assert.equal(card.props.children[0].props.permalink, 'p');

  const Preview = patches.get('SimpleMessagePreview')!('Preview');
  contextValue = true;
  assert.equal(Preview({ msg: 'm' }).props.withQuotes, true);
  contextValue = false;
  assert.equal(Preview({}).props.withQuotes, undefined);
  assert.equal(Preview({ withQuotes: true }).props.withQuotes, true);
});
