import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addPresence, cardToast, createToasts, stackedToasts } from '../toasts.ts';

const texts = (toasts: readonly { text: string }[]) => toasts.map(({ text }) => text);
const inSlack = { surface: 'slack', callSurface: 'slack' } as const;
const onCard = { ...inSlack, seesEveryone: false };

describe('createToasts', () => {
  it('keeps several messages at once, each for its own time', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const toasts = createToasts();
    toasts.add({ kind: 'success', text: 'Link copied' });
    toasts.add({ kind: 'error', text: 'Camera failed' });
    t.mock.timers.tick(4000);
    assert.deepEqual(texts(toasts.get()), ['Camera failed']);
    t.mock.timers.tick(4000);
    assert.deepEqual(toasts.get(), []);
  });

  it('refreshes a repeated message instead of adding another', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const toasts = createToasts();
    toasts.add({ kind: 'success', text: 'Link copied' });
    const [{ id }] = toasts.get();
    t.mock.timers.tick(3000);
    toasts.add({ kind: 'success', text: 'Link copied' });
    t.mock.timers.tick(3000);
    assert.deepEqual(
      toasts.get().map((toast) => toast.id),
      [id],
    );
    t.mock.timers.tick(1000);
    assert.deepEqual(toasts.get(), []);
  });

  it('holds the time of paused and waiting messages, then carries on', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const toasts = createToasts();
    const view = {};
    toasts.add({ kind: 'success', text: 'first' });
    toasts.add({ kind: 'success', text: 'second' });
    const [first, second] = toasts.get().map(({ id }) => id);
    t.mock.timers.tick(1000);
    toasts.watch(view, { shown: [first], waiting: [second], paused: true });
    t.mock.timers.tick(60_000);
    assert.equal(toasts.get().length, 2);
    toasts.watch(view, { shown: [first], waiting: [second], paused: false });
    t.mock.timers.tick(3000);
    assert.deepEqual(texts(toasts.get()), ['second']);
    t.mock.timers.tick(60_000);
    assert.equal(toasts.get().length, 1);
    toasts.watch(view, null);
    t.mock.timers.tick(3000);
    assert.deepEqual(toasts.get(), []);
  });

  it('runs a message another window shows, even while it waits in this one', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const toasts = createToasts();
    toasts.add({ kind: 'success', text: 'copied' });
    const [{ id }] = toasts.get();
    toasts.watch({}, { shown: [], waiting: [id], paused: false });
    toasts.watch({}, { shown: [id], waiting: [], paused: false });
    t.mock.timers.tick(4000);
    assert.deepEqual(toasts.get(), []);
  });

  it('keeps an endless message until it is replaced', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const toasts = createToasts();
    toasts.add({ key: 'connection', kind: 'warning', text: 'Reconnecting…', ms: Infinity });
    t.mock.timers.tick(600_000);
    assert.equal(toasts.get().length, 1);
    toasts.add({ key: 'connection', kind: 'success', text: 'Reconnected', ms: 2500 });
    t.mock.timers.tick(2500);
    assert.deepEqual(toasts.get(), []);
  });
});

describe('choosing what to show', () => {
  it('stacks the newest three and leaves messages meant for cards out', () => {
    const toasts = createToasts();
    for (const text of ['1', '2', '3', '4']) toasts.add({ kind: 'info', text });
    addPresence(toasts, 'joined', 'U1', () => 'Avery');
    const { shown, waiting } = stackedToasts(toasts.get(), inSlack);
    assert.deepEqual(texts(shown), ['4', '3', '2']);
    assert.deepEqual(texts(waiting), ['1']);
    toasts.clear();
  });

  it('shows a card the most serious message, then the oldest, and quiet ones only when nothing else is up', () => {
    const toasts = createToasts();
    addPresence(toasts, 'joined', 'U1', () => 'Avery');
    assert.equal(cardToast(toasts.get(), onCard).toast?.text, 'Avery joined');
    assert.equal(cardToast(toasts.get(), { ...onCard, seesEveryone: true }).toast, undefined);
    toasts.add({ kind: 'info', text: 'muted' });
    toasts.add({ kind: 'error', text: 'old error' });
    toasts.add({ kind: 'error', text: 'new error' });
    const { toast, waiting } = cardToast(toasts.get(), onCard);
    assert.equal(toast?.text, 'old error');
    assert.deepEqual(texts(waiting), ['new error', 'muted']);
    toasts.clear();
  });

  it('answers a click where it happened, or wherever the call went if that window is gone', () => {
    const toasts = createToasts();
    toasts.add({ kind: 'error', text: 'failed', from: 'pip' });
    const shows = (surface: 'slack' | 'pip', callSurface: 'slack' | 'pip') =>
      cardToast(toasts.get(), { surface, callSurface, seesEveryone: false }).toast?.text;
    assert.equal(shows('pip', 'pip'), 'failed');
    assert.equal(shows('slack', 'pip'), undefined);
    assert.equal(shows('slack', 'slack'), 'failed');
    toasts.clear();
  });
});

describe('addPresence', () => {
  const nameOf = (id: string) => ({ U1: 'Avery', U2: 'Sam' })[id] ?? id;

  it('groups people while the message is up', () => {
    const toasts = createToasts();
    const latest = () => toasts.get().at(-1)?.text;
    addPresence(toasts, 'joined', 'U1', nameOf);
    addPresence(toasts, 'joined', 'U2', nameOf);
    assert.equal(latest(), 'Avery and Sam joined');
    addPresence(toasts, 'joined', 'U3', nameOf);
    addPresence(toasts, 'joined', 'U3', nameOf);
    assert.equal(latest(), 'Avery and 2 others joined');
    addPresence(toasts, 'hand-raised', 'U1', nameOf);
    assert.equal(latest(), 'Avery raised their hand');
    toasts.clear();
  });

  it('drops "joined" when that person leaves again straight away', () => {
    const toasts = createToasts();
    addPresence(toasts, 'joined', 'U1', nameOf);
    addPresence(toasts, 'left', 'U1', nameOf);
    assert.deepEqual(texts(toasts.get()), ['Avery left']);
    toasts.clear();
  });
});
