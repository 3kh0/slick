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
const { default: SkipConfirm } = await import(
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
  const logs: unknown[][] = [];
  const styles: { css: string; key?: string }[] = [];
  const panels: (() => unknown)[] = [];
  const saved: { key: string; value: unknown }[] = [];
  const providers: ((context: any) => any[])[] = [];
  const win = eventTarget();
  const doc = { ...eventTarget(), defaultView: win, hidden: false };
  const previousReact = (globalThis as any).React;
  const previousDocument = (globalThis as any).document;
  const patches = new Map<string, any>();
  let scope: unknown;
  let effect: () => void;
  (globalThis as any).React = {
    useState: (init: () => unknown) => [init()],
    useContext: () => scope,
    useRef: () => ({ current: null }),
    useLayoutEffect: (fn: () => void) => {
      effect = fn;
    },
    Children: { toArray: (children: unknown[]) => children },
    isValidElement: (el: any) => !!el?.props,
    createContext: () => ({}),
    createElement: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
  };
  (globalThis as any).document = doc;
  t.after(() => {
    (globalThis as any).React = previousReact;
    (globalThis as any).document = previousDocument;
  });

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
    isActive: () => true,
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
    patchComponent(target: string | { displayName: string }, replace: any) {
      patches.set(
        typeof target === 'string' ? target : target.displayName,
        replace(() => null),
      );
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
      getRawState: () => state,
      refresh() {},
      dispatchThunk(name: string, args: Record<string, unknown>) {
        dispatched.push({ name, args });
        return options.dispatch ? options.dispatch() : Promise.resolve();
      },
    },
  } as unknown as SlickAPI;

  const plugin = new SkipConfirm(api, { deleteMessage: 'hold', quickDelete: true, ...options.config });
  (plugin as unknown as { log: (...args: unknown[]) => void }).log = (...args) => logs.push(args);
  plugin.start();

  const provider = providers[0];
  assert.ok(provider, 'plugin should register a toolbar action provider');
  return {
    open(name: string, props: Record<string, unknown>) {
      scope = patches.get(name)(props).props.value;
      return (footer = false, disabled = false) => {
        let calls = 0;
        const confirm = () => calls++;
        if (footer)
          patches.get('ModalFooterActions')({
            children: [
              {},
              { props: { type: 'danger', disabled, 'data-qa': 'drafts_page_draft_delete_confirm', onClick: confirm } },
            ],
          });
        else {
          const { ref } = patches.get('DeprecatedBaseDialog')({ onGo: confirm, goButtonIsDisabled: disabled }).props;
          if (ref) ref.current = { onRequestGo: confirm };
        }
        effect();
        effect();
        return calls;
      };
    },
    plugin,
    dispatched,
    logs,
    styles,
    panels,
    saved,
    window: win,
    provider,
  };
}

test('styles the quick delete button in Slack’s destructive color', (t) => {
  const f = fixture(t);
  const style = f.styles.find((entry) => entry.css.includes('[data-qa="slick_skip_confirm_delete"]'));
  assert.ok(style);
  assert.match(style.css, /var\(--dt_color-content-imp\)/);
  assert.match(style.css, /button\[data-qa="slick_skip_confirm_delete"\] path/);
  assert.match(style.css, /fill:\s*var\(--dt_color-content-imp\)/);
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
    { id: 'slick_skip_confirm_delete', name: 'Delete message', icon: 'trash' },
  );
  actions[0].onSelect(modifiers('shift'));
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

test('uses the configured modifier key for quick delete', (t) => {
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

test('only skips a single own message and snapshots the key when opening', (t) => {
  const f = fixture(t);
  const props = { channelId: CHANNEL, ts: TS, messageExists: true };
  const open = (extra = {}) => f.open('BaseDeleteMessageDialog', { ...props, ...extra });
  const alreadyOpen = open();
  f.window.dispatch('keydown', modifiers('shift'));
  assert.equal(alreadyOpen(), 0);
  assert.equal(open()(), 1);
  assert.equal(open()(false, true), 0);
  for (const extra of [
    { rollup: {} },
    { useBulkDelete: true },
    { deleteThread: true },
    { isCanvasComment: true },
    { messageExists: false },
    { ts: 'unknown' },
  ])
    assert.equal(open(extra)(), 0);
});

test('separates scheduled messages, drafts and Later', (t) => {
  const f = fixture(t, { config: { draft: 'ask', scheduled: 'always', later: 'hold' } });
  const draft = { client_draft_id: 'id' };
  assert.equal(f.open('BaseDeleteDraftModal', { draft: { ...draft, date_scheduled: 123 } })(true), 1);
  f.window.dispatch('keydown', modifiers('shift'));
  assert.equal(f.open('BaseDeleteDraftModal', { draft })(true), 0);
  for (const itemType of ['message', 'reminder']) {
    const open = f.open('LaterRemoveModal', { savedItem: { itemType, itemId: 'id' } });
    assert.equal(open(true), itemType === 'message' ? 1 : 0);
    assert.equal(open(true), 0);
  }
});

test('restricts unpins, previews and broadcast removal to known targets', (t) => {
  const f = fixture(t, { config: { unpin: 'always', preview: 'always', broadcast: 'always' } });
  const props = { channelId: CHANNEL, ts: TS };
  for (const type of ['message', 'file'])
    assert.equal(f.open('PinnedItemRemoveConfirm', { ...props, pin: { ts: TS, type } })(), type === 'message' ? 1 : 0);
  const preview = { channelId: CHANNEL, messageTs: TS, attachmentId: 1, unfurlUrl: 'https://example.org' };
  assert.equal(f.open('BaseDeleteMessageAttachmentDialog', preview)(), 1);
  for (const extra of [{ isContactCard: true }, { isSkillCard: true }, { isAnchorLink: true }, { unfurlUrl: null }])
    assert.equal(f.open('BaseDeleteMessageAttachmentDialog', { ...preview, ...extra })(), 0);
  assert.equal(f.open('BaseRemoveBroadcastDialog', props)(), 1);
  assert.equal(f.open('BaseRemoveBroadcastDialog', { ...props, ts: 'unknown' })(), 0);
});

test('the toolbar respects Ask, opt-out and key release before clicking', (t) => {
  const context = { channelId: CHANNEL, ts: TS };
  for (const config of [{ deleteMessage: 'ask' }, { quickDelete: false }, {}]) {
    const f = fixture(t, { config });
    f.window.dispatch('keydown', modifiers('shift'));
    const actions = f.provider(context);
    assert.equal(actions.length, Object.keys(config).length ? 0 : 1);
    f.window.dispatch('keyup', modifiers(null));
    actions[0]?.onSelect(modifiers(null));
    assert.equal(f.dispatched.length, 0);
  }
});
