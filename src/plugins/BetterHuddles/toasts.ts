import type { CallSurface } from './ui/callNavigation.ts';
import type { HuddleUiServices } from './ui/context.ts';
import type { IconName } from './ui/icons.tsx';
import { createValueStore } from './valueStore.ts';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface ToastInput {
  /** Another toast with the same key replaces this one; the text, unless given. */
  key?: string;
  kind: ToastKind;
  text: string;
  icon?: IconName;
  /** Shows their photos instead of an icon. */
  userIds?: readonly string[];
  action?: { label: string; run: (ui: HuddleUiServices) => void };
  /** `window` is the full huddle; `cards` are picture in picture and the sidebar card. Both by default. */
  where?: 'window' | 'cards';
  /** On a card, only changes the title and never waits its turn. */
  quiet?: boolean;
  /** Only shows where you clicked. */
  from?: CallSurface;
  /** Infinity stays until it's removed. */
  ms?: number;
}

export interface Toast extends ToastInput {
  id: number;
  key: string;
}

/** What one window is showing; anything in `waiting` keeps its time until it's shown. */
export interface ToastView {
  shown: readonly number[];
  waiting: readonly number[];
  paused: boolean;
}

export const MAX_SHOWN = 3;
const QUIET_MS = 3000;
const KIND_MS: Record<ToastKind, number> = { success: 4000, info: 5000, warning: 8000, error: 8000 };
const RANK: Record<ToastKind, number> = { success: 0, info: 1, warning: 2, error: 3 };

export type Toasts = ReturnType<typeof createToasts>;

export function createToasts() {
  const items = createValueStore<readonly Toast[]>([]);
  const left = new Map<number, number>();
  const running = new Map<number, { timer: ReturnType<typeof setTimeout>; since: number }>();
  const views = new Map<object, ToastView>();
  let lastId = 0;

  function stop(id: number) {
    const current = running.get(id);
    if (!current) return;
    clearTimeout(current.timer);
    running.delete(id);
    left.set(id, Math.max(0, left.get(id)! - (Date.now() - current.since)));
  }

  function sync() {
    for (const { id } of items.get()) {
      const showing = [...views.values()].filter((view) => view.shown.includes(id));
      const held = showing.length
        ? showing.some((view) => view.paused)
        : [...views.values()].some((view) => view.waiting.includes(id));
      if (held) stop(id);
      else if (!running.has(id) && left.get(id) !== Infinity)
        running.set(id, { timer: setTimeout(() => dismiss(id), left.get(id)), since: Date.now() });
    }
  }

  function keep(wanted: (toast: Toast) => boolean) {
    const next = items.get().filter(wanted);
    if (next.length === items.get().length) return;
    for (const toast of items.get()) {
      if (wanted(toast)) continue;
      stop(toast.id);
      left.delete(toast.id);
    }
    items.set(next);
  }

  const dismiss = (id: number) => keep((toast) => toast.id !== id);

  return {
    get: items.get,
    subscribe: items.subscribe,
    dismiss,
    add(input: ToastInput) {
      const key = input.key ?? input.text;
      const previous = items.get().find((toast) => toast.key === key);
      const toast: Toast = { ...input, key, id: previous?.id ?? ++lastId };
      stop(toast.id);
      left.set(toast.id, input.ms ?? (input.quiet ? QUIET_MS : KIND_MS[input.kind]));
      items.set(previous ? items.get().map((item) => (item === previous ? toast : item)) : [...items.get(), toast]);
      sync();
    },
    remove: (key: string) => keep((toast) => toast.key !== key),
    clear: () => keep(() => false),
    /** A window says what it shows each time that changes, and null once it's gone. */
    watch(owner: object, view: ToastView | null) {
      if (view) views.set(owner, view);
      else views.delete(owner);
      sync();
    },
  };
}

interface Place {
  surface: CallSurface;
  /** Where the call is now. */
  callSurface: CallSurface;
}

const shownHere = ({ from }: Toast, { surface, callSurface }: Place) =>
  // Clicked in a window that's gone since: show it wherever the call went.
  !from || from === surface || (from !== 'slack' && from !== callSurface);

/** The full huddle's stack, newest first. */
export function stackedToasts(toasts: readonly Toast[], place: Place): { shown: Toast[]; waiting: Toast[] } {
  const mine = toasts.filter((toast) => toast.where !== 'cards' && shownHere(toast, place)).toReversed();
  return { shown: mine.slice(0, MAX_SHOWN), waiting: mine.slice(MAX_SHOWN) };
}

/** The one toast a card has room for: the most serious first, then the oldest. */
export function cardToast(
  toasts: readonly Toast[],
  place: Place & { seesEveryone: boolean },
): { toast: Toast | undefined; waiting: Toast[] } {
  const mine = toasts.filter(
    (toast) => toast.where !== 'window' && shownHere(toast, place) && !(toast.where === 'cards' && place.seesEveryone),
  );
  const loud = mine.filter((toast) => !toast.quiet).toSorted((a, b) => RANK[b.kind] - RANK[a.kind]);
  return { toast: loud[0] ?? mine.at(-1), waiting: loud.slice(1) };
}

const PRESENCE = {
  joined: { one: 'joined', many: 'joined', undoes: 'left' },
  left: { one: 'left', many: 'left', undoes: 'joined' },
  'hand-raised': { one: 'raised their hand', many: 'raised their hands', undoes: '' },
} as const;

export type Presence = keyof typeof PRESENCE;

/** Someone joined, left or raised a hand: for cards, where you can't see everyone. */
export function addPresence(toasts: Toasts, type: Presence, userId: string, nameOf: (userId: string) => string) {
  const find = (key: string) => toasts.get().find((toast) => toast.key === key)?.userIds ?? [];
  const { one, many, undoes } = PRESENCE[type];
  if (undoes && find(undoes).every((id) => id === userId)) toasts.remove(undoes);
  const userIds = [...find(type).filter((id) => id !== userId), userId];
  const first = nameOf(userIds[0]);
  const text =
    userIds.length === 1
      ? `${first} ${one}`
      : `${first} and ${userIds.length === 2 ? nameOf(userIds[1]) : `${userIds.length - 1} others`} ${many}`;
  toasts.add({ key: type, kind: 'info', text, userIds, where: 'cards', quiet: true });
}
