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

const CHANNEL = 'C123';
const TS = '1700000000.000100';
const SELF = 'U1';

type Listener = (event: any) => void;
type FixtureOptions = {
  config?: Record<string, unknown>;
  messageUser?: string;
  messages?: Record<string, any>;
  currentUserId?: string | null;
  props?: Record<string, unknown>;
  dispatch?: () => Promise<unknown>;
};

function eventTarget() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener(type: string, listener: Listener) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(listener);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type: string, event: Record<string, unknown> = {}) {
      for (const listener of listeners.get(type) ?? []) listener({ type, ...event });
    },
  };
}

const modifiers = (key: string | null) => ({
  shiftKey: key === 'shift',
  altKey: key === 'alt',
  ctrlKey: key === 'control',
  metaKey: key === 'meta',
});

function fixture(t: { after(fn: () => void): void }, options: FixtureOptions = {}) {
  const dispatched: { name: string; args: Record<string, unknown> }[] = [];
  const calls: unknown[][] = [];
  const closed: unknown[] = [];
  const logs: unknown[][] = [];
  const styles: { css: string; key?: string }[] = [];
  const panels: (() => unknown)[] = [];
  const saved: { key: string; value: unknown }[] = [];
  const providers: ((context: any) => any[])[] = [];
  const patches = new Map<string, (original: unknown) => (props: any) => any>();
  const win = eventTarget();
  const doc = { ...eventTarget(), defaultView: win, hidden: false };
  const previousReact = (globalThis as any).React;
  const previousDocument = (globalThis as any).document;
  (globalThis as any).React = {
    createElement: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
  };
  (globalThis as any).document = doc;
  t.after(() => {
    (globalThis as any).React = previousReact;
    (globalThis as any).document = previousDocument;
  });

  let storeUses = 0;
  class Store<T> {
    private value: T;
    constructor(value: T) {
      this.value = value;
    }
    get = () => this.value;
    set = (value: T) => {
      this.value = value;
    };
    use = () => {
      storeUses++;
      return this.value;
    };
  }

  const currentUserId = options.currentUserId === null ? undefined : (options.currentUserId ?? SELF);
  const messages = options.messages ?? {
    [CHANNEL]: { [TS]: { user: options.messageUser ?? SELF } },
  };
  const state = { bootData: { user_id: currentUserId }, messages };
  const api = {
    Store,
    signal: new AbortController().signal,
    onDocument() {
      return () => {};
    },
    setStyle(css: string, key?: string) {
      styles.push({ css, key });
    },
    settings: {
      panel(render: () => unknown) {
        panels.push(render);
        return () => {};
      },
      set(key: string, value: unknown) {
        saved.push({ key, value });
        return Promise.resolve();
      },
    },
    patchComponent(name: string | { displayName?: string }, replace: (original: unknown) => (props: any) => any) {
      patches.set(typeof name === 'string' ? name : (name.displayName ?? ''), replace);
      return () => {};
    },
    menu: {
      addToolbarActions(provider: (context: any) => any[]) {
        providers.push(provider);
        return () => {};
      },
    },
    members: {
      getCurrentMemberId: () => currentUserId,
    },
    redux: {
      getStore: () => ({ getState: () => state }),
      dispatchThunk(name: string, args: Record<string, unknown>) {
        dispatched.push({ name, args });
        return options.dispatch ? options.dispatch() : Promise.resolve();
      },
    },
  } as unknown as SlickAPI;

  const plugin = new ShiftDelete(api, options.config ?? {});
  (plugin as unknown as { log: (...args: unknown[]) => void }).log = (...args) => logs.push(args);
  plugin.start();

  const original = (event: unknown, action: unknown, ...rest: unknown[]) => {
    calls.push([event, action, ...rest]);
    return 'delegated';
  };
  const props: Record<string, any> = {
    channelId: CHANNEL,
    ts: TS,
    onSelectAction: original,
    onTriggerClose: (event: unknown) => closed.push(event),
    ...options.props,
  };
  const render = (name: string, nextProps: Record<string, any>) => {
    const patch = patches.get(name);
    assert.ok(patch, `plugin should patch ${name}`);
    const element = patch(original)(nextProps);
    assert.equal(element.type, original);
    return element.props;
  };
  const provider = providers[0];
  assert.ok(provider, 'plugin should register a toolbar action provider');
  return {
    plugin,
    dispatched,
    calls,
    closed,
    logs,
    styles,
    panels,
    saved,
    patches,
    window: win,
    provider,
    storeUses: () => storeUses,
    renderMenu: (nextProps: Record<string, any> = props) => render('MAMenu', nextProps),
    renderToolbar: (nextProps: Record<string, any> = {}) => render('MessageActions', nextProps),
  };
}

test('declares metadata and delegates a normal Delete click', (t) => {
  const f = fixture(t);
  assert.equal(ShiftDelete.id, 'ShiftDelete');
  assert.equal(ShiftDelete.pluginName, 'Shift Delete');
  assert.equal(ShiftDelete.category, 'messages');
  assert.equal(ShiftDelete.defaultEnabled, false);
  assert.deepEqual(ShiftDelete.requiredAPIs, ['members', 'menu', 'redux']);
  assert.deepEqual(ShiftDelete.liveSettings, ['key']);
  assert.equal(ShiftDelete.settings.key.type, 'text');
  assert.equal(ShiftDelete.settings.key.hidden, true);
  assert.equal(ShiftDelete.settings.key.default, 'shift');
  assert.equal(f.panels.length, 1);

  const { onSelectAction } = f.renderMenu();
  const event = modifiers(null);
  const action = { id: 'delete_message' };
  const context = { channelId: CHANNEL, ts: TS };
  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('styles the quick delete button in Slack’s destructive color', (t) => {
  const f = fixture(t);
  const style = f.styles.find((entry) => entry.css.includes('[data-qa="slick_shift_delete"]'));
  assert.ok(style);
  assert.match(style.css, /var\(--dt_color-content-imp\)/);
  assert.match(style.css, /button\[data-qa="slick_shift_delete"\] path/);
  assert.match(style.css, /fill:\s*var\(--dt_color-content-imp\)/);
});

test('Shift + Delete deletes through Slack’s thunk and closes the menu', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
  const event = modifiers('shift');
  const action = { id: 'delete_message', uiElement: 609 };
  const context = { channelId: CHANNEL, ts: TS, rollup: undefined };

  assert.equal(onSelectAction(event, action, context), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.closed, [event]);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);
});

test('accepts an arbitrary key for the menu shortcut', (t) => {
  const f = fixture(t, { config: { key: '4' } });
  const { onSelectAction } = f.renderMenu();
  const context = { channelId: CHANNEL, ts: TS };

  f.window.dispatch('keydown', { key: '4', code: 'Digit4' });
  assert.equal(onSelectAction(modifiers(null), { id: 'delete_message' }, context), true);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);

  f.window.dispatch('keyup', { key: '4', code: 'Digit4' });
  const event = modifiers(null);
  const action = { id: 'delete_message' };
  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
});

test('does not change other message actions', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
  const event = modifiers('shift');
  const action = { id: 'edit_message' };
  const context = { channelId: CHANNEL, ts: TS };

  assert.equal(onSelectAction(event, action, context), 'delegated');
  assert.deepEqual(f.calls, [[event, action, context]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('uses menu context, accepts data-qa, and passes sorted rollup timestamps', (t) => {
  const f = fixture(t);
  const { onSelectAction } = f.renderMenu();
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

  assert.equal(onSelectAction(modifiers('shift'), { 'data-qa': 'delete_message' }, context), true);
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
  const f = fixture(t, { props: { rollup: { first: { timestamps: ['2', '1'] } } } });
  const { onSelectAction } = f.renderMenu();

  assert.equal(onSelectAction(modifiers('shift'), { id: 'delete_message' }, {}), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: ['1', '2'],
      },
    },
  ]);
});

test('delegates when the message channel or timestamp is missing', (t) => {
  const f = fixture(t, { props: { channelId: '', ts: undefined } });
  const { onSelectAction } = f.renderMenu();
  const event = modifiers('shift');
  const action = { id: 'delete_message' };

  assert.equal(onSelectAction(event, action, {}), 'delegated');
  assert.deepEqual(f.calls, [[event, action, {}]]);
  assert.deepEqual(f.dispatched, []);
  assert.deepEqual(f.closed, []);
});

test('delegates safely when no original onSelectAction is supplied', (t) => {
  const f = fixture(t, { props: { onSelectAction: undefined } });
  const { onSelectAction } = f.renderMenu();

  assert.equal(onSelectAction(modifiers(null), { id: 'delete_message' }, {}), undefined);
  assert.deepEqual(f.dispatched, []);
  assert.equal(onSelectAction(modifiers('shift'), { id: 'delete_message' }, {}), true);
  assert.equal(f.dispatched.length, 1);
});

test('logs a failed delete instead of leaving an unhandled rejection', async (t) => {
  const f = fixture(t, { dispatch: () => Promise.reject(new Error('boom')) });
  const { onSelectAction } = f.renderMenu();

  assert.equal(onSelectAction(modifiers('shift'), { id: 'delete_message' }, {}), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.logs.length, 1);
  assert.equal(f.logs[0]![0], 'could not delete message');
  assert.match(String(f.logs[0]![1]), /boom/);
});

test('patches MAMenu and keeps MessageActions subscribed to held state', (t) => {
  const f = fixture(t);
  assert.deepEqual([...f.patches.keys()].toSorted(), ['MAMenu', 'MessageActions']);
  const props = f.renderToolbar({ messageContainerType: 'Channel', marker: 1 });
  assert.equal(props.marker, 1);
  assert.ok(f.storeUses() > 0);
});

test('adds a trash quick action only while the modifier is held', (t) => {
  const f = fixture(t);
  const context = { channelId: CHANNEL, ts: TS };
  assert.deepEqual(f.provider(context), []);

  f.window.dispatch('keydown', modifiers('shift'));
  const actions = f.provider(context);
  assert.equal(actions.length, 1);
  assert.deepEqual(
    { id: actions[0].id, name: actions[0].name, icon: actions[0].icon },
    { id: 'slick_shift_delete', name: 'Delete message', icon: 'trash' },
  );
  actions[0].onSelect();
  assert.deepEqual(f.dispatched, [
    {
      name: 'animateAndDeleteMessageApi',
      args: {
        channelId: CHANNEL,
        ts: TS,
        deleteThread: false,
        rollupTimestamps: [],
      },
    },
  ]);

  f.window.dispatch('keyup', modifiers(null));
  assert.deepEqual(f.provider(context), []);
});

test('uses the configured modifier key for menu and quick delete', (t) => {
  const f = fixture(t, { config: { key: 'alt' } });
  const context = { channelId: CHANNEL, ts: TS };

  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider(context), []);
  f.window.dispatch('keydown', modifiers('alt'));
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('keyup', modifiers(null));
  assert.deepEqual(f.provider(context), []);
  f.window.dispatch('pointermove', modifiers('alt'));
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('blur');
  assert.deepEqual(f.provider(context), []);

  const { onSelectAction } = f.renderMenu();
  const action = { id: 'delete_message' };
  assert.equal(onSelectAction(modifiers('shift'), action, context), 'delegated');
  assert.equal(f.dispatched.length, 0);
  assert.equal(onSelectAction(modifiers('alt'), action, context), true);
  assert.equal(f.dispatched.length, 1);
});

test('shows the quick action while an arbitrary key is held', (t) => {
  const f = fixture(t, { config: { key: '4' } });
  const context = { channelId: CHANNEL, ts: TS };
  assert.deepEqual(f.provider(context), []);

  f.window.dispatch('keydown', { key: '4', code: 'Digit4' });
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('pointermove', modifiers(null));
  assert.equal(f.provider(context).length, 1);

  f.window.dispatch('keyup', { key: '4', code: 'Digit4' });
  assert.deepEqual(f.provider(context), []);
  f.window.dispatch('keydown', { key: '!', code: 'Digit4', shiftKey: true });
  assert.equal(f.provider(context).length, 1);
  f.window.dispatch('keyup', { key: '!', code: 'Digit4', shiftKey: true });
  assert.deepEqual(f.provider(context), []);
});

test('hides the quick action for other people’s messages', (t) => {
  const f = fixture(t, { messageUser: 'U2' });
  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider({ channelId: CHANNEL, ts: TS }), []);
});

test('hides the quick action when the message is not loaded', (t) => {
  const f = fixture(t, { messages: {} });
  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider({ channelId: CHANNEL, ts: TS }), []);
});

test('hides the quick action when the current user is unknown', (t) => {
  const f = fixture(t, { currentUserId: null });
  f.window.dispatch('keydown', modifiers('shift'));
  assert.deepEqual(f.provider({ channelId: CHANNEL, ts: TS }), []);
});

test('resets held state when the key setting changes', (t) => {
  const f = fixture(t);
  const context = { channelId: CHANNEL, ts: TS };
  f.window.dispatch('keydown', modifiers('shift'));
  assert.equal(f.provider(context).length, 1);
  f.plugin.onSettingsChange();
  assert.deepEqual(f.provider(context), []);
});
