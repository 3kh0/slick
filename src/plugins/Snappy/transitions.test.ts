import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { storedScanCache } from './scanCache.ts';
import { overrideTransitions, type RuleRewriter } from './transitions.ts';

function stubGlobal(t: TestContext, name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
}

class FakeStyleRule {
  selectorText: string;
  style: { transitionDuration: string; transition: string };
  cssRules?: object[];
  constructor(selectorText: string, transition = '', cssRules?: object[]) {
    this.selectorText = selectorText;
    const duration = transition.match(/\d+m?s/)?.[0] ?? '';
    this.style = { transitionDuration: transition.includes('var(') ? '' : duration, transition };
    this.cssRules = cssRules;
  }
}
const group = (cssRules: object[]) => ({ cssRules });

function environment(t: TestContext, sheets: { cssRules: object[] }[]) {
  const queue: { at: number; run: (deadline?: unknown) => void }[] = [];
  let now = 0;
  stubGlobal(t, 'CSSStyleRule', FakeStyleRule);
  stubGlobal(t, 'document', {
    hidden: false,
    styleSheets: sheets,
    querySelector: () => ({}),
    addEventListener() {},
    removeEventListener() {},
  });
  stubGlobal(t, 'setTimeout', (run: () => void, ms: number) => queue.push({ at: now + ms, run }));
  stubGlobal(t, 'clearTimeout', () => {});
  stubGlobal(t, 'requestIdleCallback', (run: (deadline: unknown) => void) => queue.push({ at: now, run }));
  stubGlobal(t, 'cancelIdleCallback', () => {});
  let idleCalls = 0;
  return {
    get idleCalls() {
      return idleCalls;
    },
    runUntil(ms: number) {
      while (queue.length) {
        queue.sort((a, b) => a.at - b.at);
        if (queue[0].at > ms) return;
        const job = queue.shift()!;
        now = job.at;
        idleCalls++;
        job.run({ timeRemaining: () => 50 });
      }
    },
  };
}

test('emits every transitioned selector in pre-order across nested rules', (t) => {
  const rules = [
    new FakeStyleRule('.a', 'opacity 80ms'),
    group([new FakeStyleRule('.b', 'color 0s'), group([new FakeStyleRule('.c', 'var(--x)')])]),
    new FakeStyleRule('.d', 'opacity 1s', [new FakeStyleRule('&:hover', 'opacity 2s')]),
    ...Array.from({ length: 300 }, (_, i) => new FakeStyleRule(`.n${i}`, i % 100 === 0 ? 'top 5ms' : '')),
  ];
  const env = environment(t, [{ cssRules: rules }, { cssRules: [new FakeStyleRule('.e', 'left 10ms')] }]);
  const visited: string[] = [];
  const emitted: string[] = [];
  const handle = overrideTransitions((css) => emitted.push(css), {
    visit: (rule) => (visited.push(rule.selectorText), rule.selectorText),
    flush() {},
  });
  env.runUntil(60_000);
  handle.stop();

  assert.deepEqual(visited.slice(0, 5), ['.a', '.b', '.c', '.d', '&:hover']);
  assert.equal(visited.length, 306);
  assert.equal(emitted.length, 1);
  const selectors = emitted[0].split(' {')[0].split(',\n');
  assert.deepEqual(selectors, ['.a', '.c', '.d', '&:hover', '.n0', '.n100', '.n200', '.e']);
});

test('replays a cached sheet by visiting only the rules a full walk acted on', async (t) => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  } as Storage;
  const sheet = (extra = 0) => ({
    href: 'https://a.slack-edge.com/client-boot-styles.abc.min.css',
    cssRules: [
      new FakeStyleRule('.a', 'opacity 80ms'),
      group([new FakeStyleRule('.b'), group([new FakeStyleRule(':is(.c)'), new FakeStyleRule('.d', 'top 1s')])]),
      new FakeStyleRule('.e', '', [new FakeStyleRule('&:hover', 'opacity 2s')]),
      ...Array.from({ length: 200 + extra }, (_, i) => new FakeStyleRule(`.n${i}`, i === 150 ? 'left 5ms' : '')),
    ],
  });
  const boot = async (key: string, sheets: object[]) => {
    const env = environment(t, sheets as { cssRules: object[] }[]);
    const visited: string[] = [];
    const emitted: string[] = [];
    const rewriter: RuleRewriter = {
      visit(rule, selector = rule.selectorText) {
        visited.push(selector);
        return selector.startsWith(':is(') ? selector.slice(4, -1) : undefined;
      },
      flush() {},
    };
    const handle = overrideTransitions((css) => emitted.push(css), rewriter, storedScanCache(storage, 'scan', key));
    env.runUntil(60_000);
    handle.stop();
    await Promise.resolve();
    return { visited, emitted };
  };

  const full = await boot('k1', [sheet()]);
  assert.equal(full.visited.length, 206);
  const cached = await boot('k1', [sheet()]);
  assert.deepEqual(cached.visited, ['.a', ':is(.c)', '.d', '&:hover', '.n150']);
  assert.deepEqual(cached.emitted, full.emitted);
  assert.equal((await boot('k1', [sheet(1)])).visited.length, 207, 'a different rule count walks the whole sheet');
  assert.equal((await boot('k2', [sheet(1)])).visited.length, 207, 'a different key walks the whole sheet');
  assert.equal(
    (await boot('k2', [{ ...sheet(1), href: null }])).visited.length,
    207,
    'sheets without an href are never cached',
  );
});

test('the scan cache writes once per scan and skips unchanged data', async () => {
  const writes: string[] = [];
  const storage = {
    getItem: () => writes.at(-1) ?? null,
    setItem: (_: string, value: string) => void writes.push(value),
  } as unknown as Storage;
  const first = storedScanCache(storage, 'scan', 'k');
  first.set('a.css', { count: 2, paths: [[0]] });
  first.set('b.css', { count: 3, paths: [] });
  await Promise.resolve();
  assert.equal(writes.length, 1);
  const second = storedScanCache(storage, 'scan', 'k');
  second.set('a.css', second.get('a.css')!);
  second.set('b.css', second.get('b.css')!);
  await Promise.resolve();
  assert.equal(writes.length, 1);
});
