export type ModifierKey = 'shift' | 'alt' | 'control' | 'meta';
export type ModifierEvent = Pick<KeyboardEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
export type KeyLike = { key?: string; code?: string };
export type ActionDescriptor = { id?: string; 'data-qa'?: string };
export type Rollup = Record<string, { timestamps?: unknown } | undefined>;

export const DELETE_ACTION = 'delete_message';
export const DEFAULT_KEY = 'shift';

const MODIFIER_KEYS = new Set<ModifierKey>(['shift', 'alt', 'control', 'meta']);
const PUNCTUATION: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};
const KEY_LABELS: Record<string, string> = {
  shift: 'Shift',
  alt: 'Alt / Option',
  control: 'Ctrl',
  meta: 'Cmd / Meta',
  Space: 'Space',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

export function isModifierKey(key: string): key is ModifierKey {
  return MODIFIER_KEYS.has(key as ModifierKey);
}

export function normalizeKey(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) return '';
  if (value === ' ' || value === 'Spacebar') return 'Space';
  if (value === 'OS') return 'meta';
  const lower = value.toLowerCase();
  if (isModifierKey(lower)) return lower;
  return value.length === 1 ? lower : value;
}

export function resolveBinding(value: unknown): string {
  return normalizeKey(value) || DEFAULT_KEY;
}

function keyFromCode(code: string): string | null {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1]!.toLowerCase();
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (digit) return digit[1]!;
  if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  if (code === 'Space') return 'Space';
  if (code === 'Enter' || code === 'NumpadEnter') return 'Enter';
  if (code === 'Tab') return 'Tab';
  if (code === 'Backspace') return 'Backspace';
  if (code === 'Delete') return 'Delete';
  if (code === 'Escape') return 'Escape';
  if (/^Arrow(?:Up|Down|Left|Right)$/.test(code)) return code;
  return PUNCTUATION[code] ?? null;
}

export function capturedKey(event: KeyLike): string | null {
  if (
    event.key === 'Shift' ||
    event.key === 'Control' ||
    event.key === 'Alt' ||
    event.key === 'Meta' ||
    event.key === 'OS'
  ) {
    return normalizeKey(event.key);
  }
  if (event.code) {
    const fromCode = keyFromCode(event.code);
    if (fromCode) return fromCode;
  }
  const normalized = normalizeKey(event.key);
  if (!normalized || normalized === 'Unidentified' || normalized === 'Dead' || normalized === 'Process') return null;
  return normalized;
}

export function keyLabel(value: unknown): string {
  const binding = resolveBinding(value);
  if (Object.hasOwn(KEY_LABELS, binding)) return KEY_LABELS[binding]!;
  return binding.length === 1 ? binding.toUpperCase() : binding;
}

export function isModifierHeld(event: ModifierEvent | undefined, key: ModifierKey): boolean {
  if (!event) return false;
  if (key === 'alt') return event.altKey;
  if (key === 'control') return event.ctrlKey;
  if (key === 'meta') return event.metaKey;
  return event.shiftKey;
}

export function isTriggerHeld(event: ModifierEvent | undefined, binding: string, held: boolean): boolean {
  return isModifierKey(binding) ? isModifierHeld(event, binding) : held;
}

export function isDeleteAction(action: ActionDescriptor | undefined): boolean {
  return action?.id === DELETE_ACTION || action?.['data-qa'] === DELETE_ACTION;
}

export function rollupTimestamps(rollup: Rollup | undefined): string[] {
  if (!rollup || typeof rollup !== 'object') return [];
  return Object.values(rollup)
    .flatMap((entry) => (Array.isArray(entry?.timestamps) ? entry.timestamps : []))
    .filter((timestamp): timestamp is string => typeof timestamp === 'string' && timestamp.length > 0)
    .toSorted();
}

export function isOwnMessage(message: unknown, currentUserId: string | undefined): boolean {
  return (
    typeof currentUserId === 'string' &&
    currentUserId.length > 0 &&
    !!message &&
    typeof message === 'object' &&
    (message as { user?: unknown }).user === currentUserId
  );
}
