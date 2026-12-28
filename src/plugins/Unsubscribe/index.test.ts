import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { threadKey } from './thread.ts';

type Element = { type: any; props: any };

const bundle = await build({
  entryPoints: [new URL('./index.tsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  banner: {
    js: `
      const React = {
        Fragment: Symbol.for('react.fragment'),
        createElement: (type, props, ...children) => ({
          type,
          props: { ...props, children: children.length === 0 ? props?.children : children.length === 1 ? children[0] : children },
        }),
        createContext: (defaultValue) => {
          const ctx = {
            value: defaultValue,
            Provider: null,
          };
          ctx.Provider = ({ value, children }) => ({ type: ctx, props: { value, children } });
          return ctx;
        },
        memo: (fn) => fn,
        useState: (initial) => [globalThis.__failed ?? initial, value => { globalThis.__failed = value; }],
        useContext: (ctx) => ctx.value,
        useCallback: (fn) => fn,
        useMemo: (fn) => fn(),
        useEffect: (fn) => { globalThis.__effects.push(fn); },
        useSyncExternalStore: (subscribe, getSnapshot) => {
          globalThis.__subscriptions.push(subscribe);
          return getSnapshot();
        },
      };
    `,
  },
});

const { default: Unsubscribe } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.text).toString('base64')}`
);

const channelId = 'C0BMFNBG1FU';
const threadTs = '1798379042.393699';
const key = threadKey(channelId, threadTs);

function setup(initialState: Record<string, any> = {}) {
  const patches = new Map<string, (Original: any) => any>();
  const dispatched: Array<{ name: string; args: any }> = [];
  const styles: Array<{ css: string; key?: string }> = [];
  const state: Record<string, any> = initialState;
  let active = true;
  let selectorCalls = 0;

  const hooks = globalThis as typeof globalThis & {
    __failed?: boolean;
    __effects: Array<() => void>;
    __subscriptions: Array<(listener: () => void) => () => void>;
  };
  hooks.__failed = undefined;
  hooks.__effects = [];
  hooks.__subscriptions = [];

  const Toast = (props: any) => ({ type: 'Toast', props });
  const Tooltip = (props: any) => ({ type: 'Tooltip', props });

  const handlers = new Map<string, (args: any) => Promise<any>>();
  const api = {
    isActive: () => active,
    elements: { Tooltip },
    getComponent: (name: string) => (name === 'Toast' ? Toast : undefined) as any,
    patchComponent: (name: string, factory: (Original: any) => any) => {
      patches.set(name, factory);
      return () => patches.delete(name);
    },
    setStyle: (css: string, styleKey?: string) => {
      styles.push({ css, key: styleKey });
    },
    redux: {
      usePatchVersion: () => {},
      useReduxState: (selector: (s: any) => any) => {
        selectorCalls += 1;
        const first = selector(state);
        const second = selector(state);
        assert.ok(
          Object.is(first, second),
          `useReduxState selector returned unstable value: ${String(first)} vs ${String(second)}`,
        );
        return first;
      },
      getRawState: () => state,
      dispatchThunk: async (name: string, args: any) => {
        dispatched.push({ name, args });
        const handler = handlers.get(name);
        return handler ? handler(args) : undefined;
      },
    },
  };

  const plugin = new Unsubscribe(api, {});
  plugin.start();

  const renderComposer = (props: { channelId?: string; threadTs?: string }): Element | null => {
    hooks.__effects = [];
    hooks.__subscriptions = [];
    const textyButtons = patches.get('TextyButtons')!(() => null);
    const providerEl = textyButtons(props);
    const provider = providerEl.type(providerEl.props);
    provider.type.value = provider.props.value;
    const overflow = patches.get('TextyButtonOverflow')!(() => null);
    const native = [{ type: 'button', props: {} }];
    const result = overflow({ children: native });
    if (!props.threadTs) {
      assert.equal(result.props.children, native);
      return null;
    }
    const toggle = result.props.children[1];
    return toggle.type(toggle.props);
  };

  const flushEffects = () => {
    for (const effect of hooks.__effects) effect();
  };

  return {
    plugin,
    state,
    dispatched,
    styles,
    handlers,
    renderComposer,
    flushEffects,
    setActive: (next: boolean) => {
      active = next;
    },
    setGetComponent: (next: (name: string) => any) => {
      api.getComponent = next;
    },
    getSelectorCalls: () => selectorCalls,
  };
}

test('channel composers do not render a button even when a thread view is open', () => {
  const ctx = setup({
    view: Object.create({
      'v2::main::activity-inbox::secondary': { id: 'thread', params: { threadId: key } },
    }),
  });
  const rendered = ctx.renderComposer({ channelId });
  assert.equal(rendered, null);
  assert.equal(ctx.getSelectorCalls(), 0);
  ctx.flushEffects();
  assert.deepEqual(ctx.dispatched, []);
});

test('thread composer renders stable primitive selectors, fetches once, and toggles subscription', async () => {
  const ctx = setup({ threadSub: {} });
  ctx.handlers.set('getSubscribed', async () => {
    ctx.state.threadSub[key] = { subscribed: true };
  });
  ctx.handlers.set('updateThreadSubscription', async (args) => {
    ctx.state.threadSub[key] = { subscribed: args.subscribed };
  });

  const first = ctx.renderComposer({ channelId, threadTs });
  assert.ok(first);
  assert.equal(first.props.children.props['aria-label'], 'Checking thread notifications…');
  assert.equal(first.props.children.props['aria-pressed'], undefined);
  assert.equal(first.props.children.props['aria-busy'], true);
  const icon = first.props.children.props.children;
  assert.equal(icon.type.name, 'BellIcon');
  assert.equal(icon.props.muted, false);
  assert.match(first.props.children.props.className, /\bc-icon_button\b/);

  ctx.flushEffects();
  await Promise.resolve();
  assert.equal(ctx.dispatched.filter((d) => d.name === 'getSubscribed').length, 1);

  ctx.renderComposer({ channelId, threadTs });
  ctx.flushEffects();
  await Promise.resolve();
  assert.equal(ctx.dispatched.filter((d) => d.name === 'getSubscribed').length, 1);

  const button = ctx.renderComposer({ channelId, threadTs })!.props.children;
  button.props.onClick();
  await new Promise((resolve) => setImmediate(resolve));

  const update = ctx.dispatched.find((d) => d.name === 'updateThreadSubscription');
  assert.deepEqual(update?.args, {
    channelId,
    ts: threadTs,
    subscribed: false,
    messageContainerType: 'thread',
  });
  const toast = ctx.dispatched.find((d) => d.name === 'enqueueToast');
  assert.equal(toast?.args.element.props.children, 'Turned off notifications for replies.');

  const second = ctx.renderComposer({ channelId, threadTs });
  assert.ok(second);
  assert.equal(second.props.children.props['aria-label'], 'Get notified about new replies');
  assert.equal(second.props.children.props['aria-pressed'], true);
  assert.equal(second.props.children.props.children.props.muted, true);
  assert.ok(ctx.getSelectorCalls() >= 3);
});

test('toggle guards concurrent clicks and reports failures with a toast', async () => {
  const ctx = setup({ threadSub: Object.create({ [key]: { subscribed: true } }) });
  let rejectUpdate!: (err: Error) => void;
  ctx.handlers.set(
    'updateThreadSubscription',
    () =>
      new Promise((_, reject) => {
        rejectUpdate = reject;
      }),
  );

  const rendered = ctx.renderComposer({ channelId, threadTs });
  assert.ok(rendered);
  const onClick = rendered.props.children.props.onClick;
  onClick();
  onClick();
  await Promise.resolve();
  assert.equal(ctx.dispatched.filter((d) => d.name === 'updateThreadSubscription').length, 1);

  rejectUpdate(new Error('network down'));
  await new Promise((resolve) => setImmediate(resolve));
  const toast = ctx.dispatched.find((d) => d.name === 'enqueueToast');
  assert.equal(toast?.args.element.props.children, 'Couldn’t update thread notifications.');
});

test('stop clears state and suppresses toasts from in-flight failures', async () => {
  const ctx = setup({ threadSub: { [key]: { subscribed: true } } });
  let rejectUpdate!: (err: Error) => void;
  ctx.handlers.set(
    'updateThreadSubscription',
    () =>
      new Promise((_, reject) => {
        rejectUpdate = reject;
      }),
  );

  const rendered = ctx.renderComposer({ channelId, threadTs });
  assert.ok(rendered);
  rendered.props.children.props.onClick();
  await Promise.resolve();

  ctx.setActive(false);
  ctx.plugin.stop();
  rejectUpdate(new Error('cancelled'));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(ctx.dispatched.filter((d) => d.name === 'enqueueToast').length, 0);
});

test('missing Toast does not reject a successful unsubscribe', async () => {
  const ctx = setup({ threadSub: { [key]: { subscribed: true } } });
  ctx.handlers.set('updateThreadSubscription', async (args) => {
    ctx.state.threadSub[key] = { subscribed: args.subscribed };
  });
  const rendered = ctx.renderComposer({ channelId, threadTs });
  assert.ok(rendered);
  ctx.setGetComponent(() => {
    throw new Error('[slick] could not find component: Toast');
  });
  rendered.props.children.props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ctx.dispatched.filter((d) => d.name === 'updateThreadSubscription').length, 1);
  assert.equal(ctx.dispatched.filter((d) => d.name === 'enqueueToast').length, 0);
});

test('loading deduplicates lookups and ignores clicks until the state is known', async () => {
  const ctx = setup({ threadSub: {} });
  let resolveFetch!: () => void;
  ctx.handlers.set(
    'getSubscribed',
    () =>
      new Promise<void>((resolve) => {
        resolveFetch = resolve;
      }),
  );
  ctx.handlers.set('updateThreadSubscription', async (args) => {
    ctx.state.threadSub[key] = { subscribed: args.subscribed };
  });

  const rendered = ctx.renderComposer({ channelId, threadTs });
  assert.ok(rendered);
  ctx.flushEffects();
  assert.equal(rendered.props.children.props.disabled, true);
  ctx.renderComposer({ channelId, threadTs });
  ctx.flushEffects();
  rendered.props.children.props.onClick();
  await Promise.resolve();
  assert.equal(ctx.dispatched.filter((d) => d.name === 'getSubscribed').length, 1);

  ctx.state.threadSub[key] = { subscribed: false };
  resolveFetch();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(!ctx.dispatched.some((d) => d.name === 'updateThreadSubscription'));
  ctx.renderComposer({ channelId, threadTs })!.props.children.props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  const update = ctx.dispatched.find((d) => d.name === 'updateThreadSubscription');
  assert.deepEqual(update?.args, {
    channelId,
    ts: threadTs,
    subscribed: true,
    messageContainerType: 'thread',
  });
});

test('busy notifications are scoped to the toggled thread key', async () => {
  const otherTs = '1798379043.000001';
  const ctx = setup({
    threadSub: {
      [key]: { subscribed: true },
      [threadKey(channelId, otherTs)]: { subscribed: true },
    },
  });
  let resolveUpdate!: () => void;
  ctx.handlers.set(
    'updateThreadSubscription',
    () =>
      new Promise<void>((resolve) => {
        resolveUpdate = resolve;
      }),
  );

  const hooks = globalThis as typeof globalThis & {
    __subscriptions: Array<(listener: () => void) => () => void>;
  };
  let targetNotified = 0;
  let otherNotified = 0;
  const first = ctx.renderComposer({ channelId, threadTs })!;
  const unsubTarget = hooks.__subscriptions[0]!(() => {
    targetNotified += 1;
  });
  ctx.renderComposer({ channelId, threadTs: otherTs });
  const unsubOther = hooks.__subscriptions[0]!(() => {
    otherNotified += 1;
  });

  first.props.children.props.onClick();
  await Promise.resolve();
  resolveUpdate();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(targetNotified, 2);
  assert.equal(otherNotified, 0);
  unsubTarget();
  unsubOther();
});

test('stylesheet avoids removed --dt_color-surf-ter token', () => {
  const ctx = setup();
  const buttonCss = ctx.styles.find((s) => s.key === 'button')?.css ?? '';
  assert.ok(buttonCss.length > 0);
  assert.doesNotMatch(buttonCss, /--dt_color-surf-ter/);
});

for (const failure of ['rejected', 'missing']) {
  test(`a ${failure} subscription lookup can be retried without changing notifications`, async () => {
    const ctx = setup({ threadSub: {} });
    ctx.handlers.set('getSubscribed', async () => {
      if (failure === 'rejected') throw new Error('offline');
    });
    const button = () => ctx.renderComposer({ channelId, threadTs })!.props.children.props;
    button();
    ctx.flushEffects();
    await new Promise((resolve) => setImmediate(resolve));
    const retry = button();
    assert.match(retry['aria-label'], /retry/);
    assert.equal(retry.disabled, false);
    assert.equal(retry['aria-pressed'], undefined);
    ctx.handlers.set('getSubscribed', async () => {
      ctx.state.threadSub[key] = { subscribed: false };
    });
    retry.onClick();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      ctx.dispatched.map((d) => d.name),
      ['getSubscribed', 'getSubscribed'],
    );
    const loaded = button();
    assert.equal(loaded['aria-pressed'], true);
    delete ctx.state.threadSub[key];
    loaded.onClick();
    assert.equal(ctx.dispatched.length, 2);
  });
}
