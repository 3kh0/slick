import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import type { SlickAPI } from '$slick';

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { default: ShiftDelete } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

type FixtureOptions = {
  rollup?: Record<string, { timestamps?: unknown }> | undefined;
  props?: Record<string, unknown>;
  dispatch?: () => Promise<unknown>;
};

function fixture(t: { after(fn: () => void): void }, options: FixtureOptions = {}) {
  const dispatched: { name: string; args: Record<string, unknown> }[] = [];
  const calls: unknown[][] = [];
  const closed: unknown[] = [];
  const logs: unknown[][] = [];
  const patches = new Map<string, (original: unknown) => (props: any) => any>();
  const previousReact = (globalThis as any).React;
  (globalThis as any).React = {
    createElement: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
  };
  t.after(() => {
    (globalThis as any).React = previousReact;
  });

  const api = {
    patchComponent(name: string, replace: (original: unknown) => (props: any) => any) {
      patches.set(name, replace);
      return () => {};
    },
    redux: {
      dispatchThunk(name: string, args: Record<string, unknown>) {
        dispatched.push({ name, args });
        return options.dispatch ? options.dispatch() : Promise.resolve();
      },
    },
  } as unknown as SlickAPI;

  const plugin = new ShiftDelete(api, {});
  (plugin as unknown as { log: (...args: unknown[]) => void }).log = (...args) => logs.push(args);
  plugin.start();

  const original = (event: unknown, action: unknown, ...rest: unknown[]) => {
    calls.push([event, action, ...rest]);
    return 'delegated';
  };
  const props: Record<string, any> = {
    channelId: 'C123',
    ts: '1700000000.000100',
    rollup: options.rollup,
    onSelectAction: original,
    onTriggerClose: (event: unknown) => closed.push(event),
    ...options.props,
  };
  const patch = patches.get('MAMenu');
  assert.ok(patch, 'plugin should patch MAMenu');
  const render = (nextProps: Record<string, any> = props): Record<string, any> => {
    const element = patch(original)(nextProps);
    assert.equal(element.type, original);
    return element.props;
  };
  return { dispatched, calls, closed, logs, render };
}

test('declares metadata and delegates a normal Delete click', (t) => {
  const f = fixture(t);
  assert.equal(ShiftDelete.id, 'ShiftDelete');
  assert.equal(ShiftDelete.pluginName, 'Shift Delete');
  assert.equal(ShiftDelete.category, 'messages');
  assert.equal(ShiftDelete.defaultEnabled, false);
  assert.deepEqual(ShiftDelete.requiredAPIs, ['redux']);

  const { onSelectAction } = f.render();
  const event = { shiftKey: false };
  const action = { id: 'delete_message' };
  const context = { channelId: 'C123', ts: '1700000000.000100' };
  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('Shift + Delete deletes through Slack’s thunk and closes the menu', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.render();
  const event = { shiftKey: true };
  const action = { id: 'delete_message', uiElement: 609 };
  const context = { channelId: 'C123', ts: '1700000000.000100', rollup: undefined };

  assert.equal(onSelectAction(event, action, context), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.closed, [event]);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: 'C123',
        ts: '1700000000.000100',
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);
});

test('Shift does not change other message actions', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.render();
  const event = { shiftKey: true };
  const action = { id: 'edit_message' };
  const context = { channelId: 'C123', ts: '1700000000.000100' };

  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('uses menu context, accepts data-qa, and passes sorted rollup timestamps', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.render();
  const context = {
    channelId: 'CCTX',
    ts: '2.3',
    rollup: {
      first: { timestamps: ['3', '1'] },
      second: { timestamps: ['2', '', 'bad'] },
      empty: {},
      broken: { timestamps: 'nope' },
    },
  };

  assert.equal(onSelectAction({ shiftKey: true }, { 'data-qa': 'delete_message' }, context), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: 'CCTX',
        ts: '2.3',
        deleteThread: false,
        rollupTimestamps: ['1', '2', '3', 'bad'],
      },
    },
  ]);
});

test('falls back to menu props when context fields are missing', (t) => {
  const f = fixture(t, { rollup: { first: { timestamps: ['2', '1'] } } });
  const { onSelectAction } = f.render();

  assert.equal(onSelectAction({ shiftKey: true }, { id: 'delete_message' }, {}), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: 'C123',
        ts: '1700000000.000100',
        deleteThread: false,
        rollupTimestamps: ['1', '2'],
      },
    },
  ]);
});

test('delegates when the message channel or timestamp is missing', (t) => {
  const f = fixture(t, { props: { channelId: '', ts: undefined } });
  const { onSelectAction } = f.render();
  const event = { shiftKey: true };
  const action = { id: 'delete_message' };

  assert.equal(onSelectAction(event, action, {}), 'delegated');
  assert.deepEqual(f.calls, [[event, action, {}]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('delegates safely when no original onSelectAction is supplied', (t) => {
  const f = fixture(t, { props: { onSelectAction: undefined } });
  const { onSelectAction } = f.render();

  assert.equal(onSelectAction({ shiftKey: false }, { id: 'delete_message' }, {}), undefined);
  assert.deepEqual(f.dispatched, []);
  assert.equal(onSelectAction({ shiftKey: true }, { id: 'delete_message' }, {}), true);
  assert.equal(f.dispatched.length, 1);
});

test('logs a failed delete instead of leaving an unhandled rejection', async (t) => {
  const f = fixture(t, { dispatch: () => Promise.reject(new Error('boom')) });
  const { onSelectAction } = f.render();

  assert.equal(onSelectAction({ shiftKey: true }, { id: 'delete_message' }, {}), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.logs.length, 1);
  assert.equal(f.logs[0]![0], 'shift delete failed');
  assert.match(String(f.logs[0]![1]), /boom/);
});
