import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isEntranceOrExit, shortenAnimations } from './animations.ts';

type Frame = Record<string, unknown>;

function effect(frames: Frame[], timing: { iterations?: number; duration?: number | string } = {}) {
  const updates: { duration: number }[] = [];
  return {
    updates,
    target: null as Element | null,
    pseudoElement: null as string | null,
    getComputedTiming: () => ({ iterations: 1, duration: 160, ...timing }),
    getKeyframes: () =>
      frames.map((frame, i) => ({ offset: null, computedOffset: i / (frames.length - 1), easing: 'ease', ...frame })),
    updateTiming: (value: { duration: number }) => {
      updates.push(value);
    },
  };
}

test('accepts a single fade or slide between two different states', () => {
  assert.equal(isEntranceOrExit(effect([{ opacity: '0' }, { opacity: '1' }])), true);
  assert.equal(
    isEntranceOrExit(
      effect([
        { transform: 'translateY(20px)', opacity: '0' },
        { transform: 'none', opacity: '1' },
      ]),
    ),
    true,
  );
  assert.equal(isEntranceOrExit(effect([{ opacity: '1' }, {}])), true);
});

test('leaves timed, looping, stepped and attention animations alone', () => {
  const fade = [{ opacity: '0' }, { opacity: '1' }];
  assert.equal(isEntranceOrExit(effect(fade, { iterations: 2 })), false);
  assert.equal(isEntranceOrExit(effect(fade, { iterations: Infinity })), false);
  assert.equal(isEntranceOrExit(effect(fade, { duration: 3000 })), false);
  assert.equal(isEntranceOrExit(effect(fade, { duration: 'auto' })), false);
  assert.equal(isEntranceOrExit(effect(fade, { duration: 0.01 })), false);
  assert.equal(isEntranceOrExit(effect([{ opacity: '1' }, { opacity: '1' }])), false);
  assert.equal(isEntranceOrExit(effect([{ opacity: '0' }, { opacity: '0' }, { opacity: '1' }])), false);
  assert.equal(isEntranceOrExit(effect([{ backgroundColor: 'red' }, { backgroundColor: 'blue' }])), false);
  assert.equal(
    isEntranceOrExit(
      effect([
        { opacity: '0', width: '0px' },
        { opacity: '1', width: '10px' },
      ]),
    ),
    false,
  );
  assert.equal(isEntranceOrExit(effect([{ opacity: '0', easing: 'steps(2, end)' }, { opacity: '1' }])), false);
});

test('shortens only the started animation on the event target and stops listening', () => {
  class FakeElement {
    animations: object[] = [];
    getAnimations() {
      return this.animations;
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  Object.defineProperty(globalThis, 'Element', { value: FakeElement, configurable: true });
  try {
    let listener: ((event: unknown) => void) | undefined;
    const root = {
      addEventListener: (_: string, fn: (event: unknown) => void) => (listener = fn),
      removeEventListener: (_: string, fn: unknown) => fn === listener && (listener = undefined),
    };
    const target = new FakeElement();
    const enter = effect([{ opacity: '0' }, { opacity: '1' }]);
    const other = effect([{ opacity: '0' }, { opacity: '1' }]);
    const toast = effect([{ opacity: '0' }, { opacity: '1' }], { duration: 3000 });
    for (const e of [enter, other, toast]) e.target = target as unknown as Element;
    target.animations = [
      { animationName: 'enter', effect: enter },
      { animationName: 'other', effect: other },
      { animationName: 'toast', effect: toast },
    ];
    const handle = shortenAnimations(root as unknown as Document);
    listener!({ target, animationName: 'enter', pseudoElement: '' });
    listener!({ target, animationName: 'enter', pseudoElement: '' });
    listener!({ target, animationName: 'toast', pseudoElement: '' });
    assert.equal(enter.updates.length, 1);
    assert.ok(enter.updates[0].duration < 1);
    assert.equal(other.updates.length, 0);
    assert.equal(toast.updates.length, 0);
    handle.stop();
    assert.equal(listener, undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'Element', previous);
    else Reflect.deleteProperty(globalThis, 'Element');
  }
});

test('with all, ends every timed animation, cancels loops and finishes inline transitions', () => {
  class FakeElement {
    animations: object[] = [];
    getAnimations() {
      return this.animations;
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  Object.defineProperty(globalThis, 'Element', { value: FakeElement, configurable: true });
  try {
    const listeners = new Map<string, (event: unknown) => void>();
    const root = {
      addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
      removeEventListener: (type: string, fn: unknown) => listeners.get(type) === fn && listeners.delete(type),
    };
    const target = new FakeElement();
    const toast = effect([{ opacity: '0' }, { opacity: '1' }], { duration: 3000 });
    const spinner = effect([{ transform: 'rotate(0)' }, { transform: 'rotate(1turn)' }], { iterations: Infinity });
    const scroll = effect([{ opacity: '0' }, { opacity: '1' }], { duration: 'auto' });
    const fade = effect([{ opacity: '0' }, { opacity: '1' }]);
    for (const e of [toast, spinner, scroll, fade]) e.target = target as unknown as Element;
    let cancelled = 0;
    let finished = 0;
    target.animations = [
      { animationName: 'toast', effect: toast, cancel: () => cancelled++ },
      { animationName: 'spin', effect: spinner, cancel: () => cancelled++ },
      { animationName: 'scroll', effect: scroll, cancel: () => cancelled++ },
      { transitionProperty: 'opacity', effect: fade, finish: () => finished++ },
    ];
    const handle = shortenAnimations(root as unknown as Document, { all: true });
    for (const animationName of ['toast', 'spin', 'scroll']) {
      listeners.get('animationstart')!({ target, animationName, pseudoElement: '' });
    }
    listeners.get('transitionrun')!({ target, propertyName: 'opacity', pseudoElement: '' });
    listeners.get('transitionrun')!({ target, propertyName: 'width', pseudoElement: '' });
    assert.deepEqual(toast.updates, [{ duration: 0.01, delay: 0 }]);
    assert.equal(spinner.updates.length, 0);
    assert.equal(cancelled, 1);
    assert.equal(scroll.updates.length, 0);
    assert.equal(finished, 1);
    handle.stop();
    assert.equal(listeners.size, 0);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'Element', previous);
    else Reflect.deleteProperty(globalThis, 'Element');
  }
});
