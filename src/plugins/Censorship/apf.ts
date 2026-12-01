// Glue between Censorship's settings and the ported AdvancedProfanityFilter
// engine. Option names follow Censorship; behavior and defaults are the
// extension's. Custom terms use APF's own `word=substitution` and `;;`
// multi-substitution syntax.

import Config from './config.ts';
import { FALSE, FILTER_METHODS, MATCH_METHODS, TRUE, type MatchMethodId } from './constants.ts';
import Filter from './filter.ts';

export type ApfSettings = {
  filterMethod: string;
  filterProfanity: boolean;
  terms: string;
  allowlist: string;
  wordMatchMethod: string;
  wordRepeat: boolean;
  wordSeparators: boolean;
  defaultSubstitution: string;
  preserveCase: boolean;
  substitutionMark: boolean;
  censorCharacter: string;
  censorFixedLength: number;
  keepFirstLetter: boolean;
  keepLastLetter: boolean;
};

const FILTER_METHOD_IDS: Record<string, number> = {
  censor: FILTER_METHODS.CENSOR,
  substitute: FILTER_METHODS.SUBSTITUTE,
  remove: FILTER_METHODS.REMOVE,
};

const MATCH_METHOD_IDS: Record<string, number> = {
  exact: MATCH_METHODS.EXACT,
  partial: MATCH_METHODS.PARTIAL,
  whole: MATCH_METHODS.WHOLE,
  regex: MATCH_METHODS.REGEX,
};

function splitTerms(value: string): string[] {
  return String(value ?? '')
    .split(/[\n,]/)
    .map((term) => term.trim())
    .filter(Boolean);
}

/** `word` or `word=sub` / `word=>sub`; subs may hold several `;;`-separated options. */
function parseTerm(term: string): { word: string; sub?: string } {
  const match = term.match(/^(.*?)(?:=>|=)(.*)$/);
  if (!match) return { word: term };
  return { word: match[1].trim(), sub: match[2].trim() };
}

export function buildConfig(settings: ApfSettings): Config {
  const cfg = new Config({
    filterMethod: FILTER_METHOD_IDS[settings.filterMethod] ?? FILTER_METHODS.SUBSTITUTE,
    censorCharacter: settings.censorCharacter || '*',
    censorFixedLength: settings.censorFixedLength,
    defaultSubstitution: settings.defaultSubstitution || 'censored',
    preserveCase: settings.preserveCase,
    preserveFirst: settings.keepFirstLetter,
    preserveLast: settings.keepLastLetter,
    substitutionMark: settings.substitutionMark,
    defaultWordMatchMethod: (MATCH_METHOD_IDS[settings.wordMatchMethod] ?? MATCH_METHODS.EXACT) as MatchMethodId,
    defaultWordRepeat: settings.wordRepeat ? TRUE : FALSE,
    defaultWordSeparators: settings.wordSeparators ? TRUE : FALSE,
    iWordAllowlist: splitTerms(settings.allowlist).map((word) => word.toLowerCase()),
    words: {},
  });

  // Custom terms first, so they win over the same word in the built-in list.
  for (const term of splitTerms(settings.terms)) {
    const { word, sub } = parseTerm(term);
    if (word) cfg.addWord(word, { sub });
  }
  if (settings.filterProfanity) {
    for (const [word, options] of Object.entries(Config._defaultWords)) {
      cfg.addWord(word, { ...options });
    }
  }

  return cfg;
}

export function buildFilter(settings: ApfSettings): Filter {
  const filter = new Filter(buildConfig(settings));
  filter.init();
  return filter;
}
