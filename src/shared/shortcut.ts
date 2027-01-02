type KeyEventLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;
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
const MAC_SYMBOLS: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };

const COMBO = /^(?:(?:Ctrl|Alt|Shift|Meta)\+)+(?:Enter|[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|[[\]\\;',./\-=`])$/;

export function isCombo(value: unknown, allowEnter = false): value is string {
  return (
    typeof value === 'string' &&
    (allowEnter || !value.endsWith('+Enter')) &&
    COMBO.test(value) &&
    /(?:Ctrl|Alt|Meta)\+/.test(value)
  );
}

// Physical keys (event.code), so a shortcut survives keyboard layouts and Option-modified characters.
function keyName(code: string): string | null {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1]!;
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (digit) return digit[1]!;
  if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return PUNCTUATION[code] ?? null;
}

// A shortcut needs Ctrl, Alt or Meta, so typing (even with Shift) never triggers one.
export function comboFromEvent(event: KeyEventLike, allowEnter = false): string | null {
  if (!event.ctrlKey && !event.altKey && !event.metaKey) return null;
  const key = allowEnter && (event.code === 'Enter' || event.code === 'NumpadEnter') ? 'Enter' : keyName(event.code);
  if (!key) return null;
  const held = { Ctrl: event.ctrlKey, Alt: event.altKey, Shift: event.shiftKey, Meta: event.metaKey };
  return [...ORDER.filter((modifier) => held[modifier]), key].join('+');
}

const NAVIGATION = /^(?:Tab|Home|End|Arrow(?:Left|Right|Up|Down))$/;

// Like comboFromEvent, but also takes Tab, Home, End and the arrows, for actions plugins register.
export function actionComboFromEvent(event: KeyEventLike): string | null {
  if (!event.ctrlKey && !event.altKey && !event.metaKey) return null;
  const key = NAVIGATION.test(event.code) ? event.code : keyName(event.code);
  if (!key) return null;
  const held = { Ctrl: event.ctrlKey, Alt: event.altKey, Shift: event.shiftKey, Meta: event.metaKey };
  return [...ORDER.filter((modifier) => held[modifier]), key].join('+');
}

const ARROWS: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };

export function formatCombo(combo: string, mac: boolean): string {
  const parts = combo.split('+');
  const last = parts.pop()!;
  const key = ARROWS[last] ?? last;
  if (mac) return parts.map((part) => MAC_SYMBOLS[part] ?? part).join('') + key;
  return [...parts.map((part) => (part === 'Meta' ? 'Win' : part)), key].join('+');
}
