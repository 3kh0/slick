import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { default: AntiZalgo } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

const SELF = 'U0SELF001';
const long = `a${'\u0301'.repeat(9)}`;
const short = `a${'\u0301'.repeat(3)}`;

function start() {
  const slices = new Map<string, (id: string, value: any) => any>();
  const components = new Map<string, (original: unknown) => (props: any) => any>();
  const plugin = new AntiZalgo(
    {
      members: { getCurrentMemberId: () => SELF },
      redux: { patchSlice: (name: string, map: (id: string, value: any) => any) => slices.set(name, map) },
      patchComponent: (name: string, wrap: (original: unknown) => (props: any) => any) => components.set(name, wrap),
      setStyle() {},
    },
    {},
  );
  plugin.start();
  return { slices, components };
}

test('cleans other members and bots but never your own member', () => {
  const { slices } = start();
  const member = { profile: { real_name: long } };
  assert.equal(slices.get('members')!('U0OTHER01', member).profile.real_name, short);
  assert.equal(slices.get('members')!(SELF, member), member);
  assert.equal(slices.get('bots')!('B1', { name: long }).name, short);
});

test('cleans sender names and profile locations', () => {
  const { components } = start();
  const previousReact = (globalThis as any).React;
  (globalThis as any).React = { createElement: (_type: unknown, props: unknown) => props };
  try {
    const render = (name: string, props: object) => components.get(name)!(null)(props);
    assert.deepEqual(render('BaseMessageSender', { name: long, overrideNameText: long, botId: 'B1' }), {
      name: short,
      overrideNameText: short,
      botId: 'B1',
    });
    assert.equal(render('PrimaryLocation', { city: { text: long }, state: null }).city.text, short);
  } finally {
    (globalThis as any).React = previousReact;
  }
});
