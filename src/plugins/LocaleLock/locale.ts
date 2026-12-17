// Wherever code passes `undefined` (or nothing at all) as the locale, `Intl`
// and the `toLocale…` methods fall back to the browser's default locale, which
// Electron takes from the operating system. Slack's own strings already follow
// the language picked in Preferences, so those default-locale calls stand out:
// an English client on a Spanish computer shows "Last seen hace 42 minutos".
// These patches re-point the default at Slack's language instead. Explicit
// locale arguments are left alone: only the "whatever the browser would do"
// path changes.

export type LocalePolicy = () => {
  /** Slack's locale tag, e.g. `en-US`; `undefined` leaves the browser default alone. */
  locale: string | undefined;
  /** Also localize number formatting, or leave digits to the OS. */
  numbers: boolean;
  /** Report the locale as `navigator.language` too. */
  navigator: boolean;
};

/** Slack keeps the language picked in Preferences at `bootData.prefs.locale`. */
export function slackLocaleFrom(bootData: unknown): string | undefined {
  const locale = (bootData as { prefs?: { locale?: unknown } } | undefined | null)?.prefs?.locale;
  return isSupportedLocale(locale) ? locale : undefined;
}

const supported = new Map<string, boolean>();

/** `Intl` quietly falls back for unknown-but-well-formed tags, so ask it what it really supports. */
export function isSupportedLocale(tag: unknown): tag is string {
  if (typeof tag !== 'string' || tag.length === 0 || tag.length > 35) return false;
  let known = supported.get(tag);
  if (known === undefined) {
    try {
      known = Intl.DateTimeFormat.supportedLocalesOf([tag]).length > 0;
    } catch {
      known = false;
    }
    supported.set(tag, known);
  }
  return known;
}

/** Replace a missing or nullish `locales` argument, keep explicit ones. */
function substitute(locales: unknown, tag: string): unknown {
  if (locales === undefined || locales === null) return tag;
  if (Array.isArray(locales)) return locales.map((entry) => entry ?? tag);
  return locales;
}

const INTL_CONSTRUCTORS = [
  'DateTimeFormat',
  'RelativeTimeFormat',
  'NumberFormat',
  'Collator',
  'PluralRules',
  'ListFormat',
  'DisplayNames',
  'Segmenter',
  'DurationFormat',
] as const;

export function applyLocalePatches(policy: LocalePolicy): () => void {
  const undos: (() => void)[] = [];

  const locale = () => {
    const tag = policy().locale;
    return isSupportedLocale(tag) ? tag : undefined;
  };

  for (const name of INTL_CONSTRUCTORS) {
    const Original = (Intl as Record<string, any>)[name];
    if (typeof Original !== 'function') continue;
    const gate = name === 'NumberFormat' ? () => policy().numbers : undefined;

    const Wrapped = function (this: unknown, ...args: unknown[]) {
      if (!new.target) throw new TypeError(`Constructor ${name} requires 'new'`);
      const tag = locale();
      const allowed = gate ? gate() : true;
      const [locales, ...rest] = args;
      return Reflect.construct(
        Original,
        [tag && allowed ? substitute(locales, tag) : locales, ...rest],
        new.target === Wrapped ? Original : new.target,
      );
    };
    Wrapped.prototype = Original.prototype;
    for (const key of Reflect.ownKeys(Original)) {
      if (key === 'prototype' || key === 'name' || key === 'length') continue;
      Object.defineProperty(Wrapped, key, Object.getOwnPropertyDescriptor(Original, key) as PropertyDescriptor);
    }
    Object.defineProperty(Wrapped, 'name', { value: name, configurable: true });
    (Intl as Record<string, unknown>)[name] = Wrapped;
    undos.push(() => {
      (Intl as Record<string, unknown>)[name] = Original;
    });
  }

  const wrapMethod = (holder: object, method: string, options: { gate?: () => boolean; localeArg?: number } = {}) => {
    const holderObject = holder as Record<string, unknown>;
    const original = holderObject[method];
    if (typeof original !== 'function') return;
    const localeArg = options.localeArg ?? 0;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const tag = locale();
      const allowed = options.gate ? options.gate() : true;
      if (tag && allowed) args[localeArg] = substitute(args[localeArg], tag);
      return (original as (...args: unknown[]) => unknown).apply(this, args);
    };
    Object.defineProperty(wrapped, 'name', { value: method, configurable: true });
    holderObject[method] = wrapped;
    undos.push(() => {
      holderObject[method] = original;
    });
  };

  wrapMethod(Date.prototype, 'toLocaleString');
  wrapMethod(Date.prototype, 'toLocaleDateString');
  wrapMethod(Date.prototype, 'toLocaleTimeString');
  wrapMethod(Number.prototype, 'toLocaleString', { gate: () => policy().numbers });
  // localeCompare takes its locale second: (compareString, locales, options).
  wrapMethod(String.prototype, 'localeCompare', { localeArg: 1 });

  const systemLanguage = navigator.language;
  const systemLanguages = [...(navigator.languages ?? [])];
  Object.defineProperty(navigator, 'language', {
    configurable: true,
    get: () => (policy().navigator ? (locale() ?? systemLanguage) : systemLanguage),
  });
  Object.defineProperty(navigator, 'languages', {
    configurable: true,
    get: () => {
      if (!policy().navigator) return [...systemLanguages];
      const tag = locale();
      return Object.freeze(tag ? [tag, ...systemLanguages.filter((each) => each !== tag)] : [...systemLanguages]);
    },
  });
  undos.push(() => {
    delete (navigator as { language?: unknown }).language;
    delete (navigator as { languages?: unknown }).languages;
  });

  return () => {
    for (const undo of undos.splice(0)) undo();
  };
}
