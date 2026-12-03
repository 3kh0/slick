// Glue between Censorship's settings and the ported AdvancedProfanityFilter
// engine. The masking styles keep Censorship's old behavior; Substitute words
// and Remove are the extension's own filter methods.

import Config from './config.ts';
import { FALSE, FILTER_METHODS, MATCH_METHODS, TRUE, type MatchMethodId } from './constants.ts';
import Filter from './filter.ts';

export type Style = 'stars' | 'hashtags' | 'blocks' | 'custom' | 'substitute' | 'remove';

export type ApfSettings = {
  filterProfanity: boolean;
  terms: string;
  style: string;
  replacement: string;
  keepFirstLetter: boolean;
  keepLastLetter: boolean;
  censorFixedLength: number;
  preserveCase: boolean;
  substitutionMark: boolean;
  allowlist: string;
  wordMatchMethod: string;
  wordRepeat: boolean;
  wordSeparators: boolean;
};

const MASKS: Record<string, string> = { stars: '*', hashtags: '#', blocks: '█' };

const MATCH_METHOD_IDS: Record<string, number> = {
  exact: MATCH_METHODS.EXACT,
  partial: MATCH_METHODS.PARTIAL,
  whole: MATCH_METHODS.WHOLE,
  regex: MATCH_METHODS.REGEX,
};

// innocent words the built-in partial matches hit: found by running the list over
// /usr/share/dict/words (macOS), plus modern words that dictionary lacks
export const BUILTIN_ALLOWLIST = [
  'acolapissa',
  'bereshith',
  'brushite',
  'cushite',
  'cushitic',
  'elkoshite',
  'girgashite',
  'inspissant',
  'inspissate',
  'inspissated',
  'inspissation',
  'inspissator',
  'inspissosis',
  'kaneshite',
  'koreishite',
  'mackintoshite',
  'marshite',
  'metabrushite',
  'nipissing',
  'placuntitis',
  'placuntoma',
  'scunthorpe',
  'shiitake',
  'shiitakes',
  'shitake',
  'shitakes',
  'shiite',
  'shiites',
  'shiitic',
  'shittah',
  'shittim',
  'shittimwood',
  'slutch',
  'slutchy',
  'sluther',
  'spissated',
  'spissitude',
  'uninspissated',
  'unspissated',
  'washita',
];

// words the old Censorship list masked that APF's list lacks, as one regex since a word each costs a pass per string
const LEGACY = ['arse(?:hole)?', 'bollocks', 'cocks?', 'dick(?:s|head)?', 'pricks?', 'wankers?'];

export function resolveStyle(value: unknown): Style {
  return value === 'hashtags' ||
    value === 'blocks' ||
    value === 'custom' ||
    value === 'substitute' ||
    value === 'remove'
    ? value
    : 'stars';
}

/** Split on newlines and on commas outside brackets, so regex terms like `a{1,3}` stay whole. */
function splitTerms(value: string): string[] {
  const terms: string[] = [];
  let depth = 0;
  let term = '';
  for (const char of String(value ?? '')) {
    if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) depth = Math.max(0, depth - 1);
    if (char === '\n' || (char === ',' && depth === 0)) {
      terms.push(term);
      term = '';
      depth = 0;
    } else term += char;
  }
  terms.push(term);
  return terms.map((entry) => entry.trim()).filter(Boolean);
}

/** `word` or `word=sub` / `word=>sub` (only `=>` for regex terms); subs may hold several `;;`-separated options. */
function parseTerm(term: string, regex: boolean): { word: string; sub?: string } {
  const match = term.match(regex ? /^(.*?)=>(.*)$/ : /^(.*?)(?:=>|=)(.*)$/);
  if (!match) return { word: term };
  return { word: match[1].trim(), sub: match[2].trim() || undefined };
}

export function buildConfig(settings: ApfSettings): Config {
  const style = resolveStyle(settings.style);
  const replacement = String(settings.replacement ?? '') || 'uwu';
  const custom = style === 'custom';
  const substitute = style === 'substitute';
  const cfg = new Config({
    filterMethod:
      style === 'remove'
        ? FILTER_METHODS.REMOVE
        : custom || substitute
          ? FILTER_METHODS.SUBSTITUTE
          : FILTER_METHODS.CENSOR,
    censorCharacter: MASKS[style] ?? '*',
    censorFixedLength: Math.max(0, Number(settings.censorFixedLength) || 0),
    defaultSubstitution: replacement,
    preserveCase: substitute && settings.preserveCase !== false,
    preserveFirst: settings.keepFirstLetter === true,
    preserveLast: settings.keepLastLetter === true,
    substitutionMark: substitute && settings.substitutionMark === true,
    defaultWordMatchMethod: (MATCH_METHOD_IDS[settings.wordMatchMethod] ?? MATCH_METHODS.EXACT) as MatchMethodId,
    defaultWordRepeat: settings.wordRepeat ? TRUE : FALSE,
    defaultWordSeparators: settings.wordSeparators ? TRUE : FALSE,
    iWordAllowlist: [
      ...splitTerms(settings.allowlist).map((word) => word.toLowerCase()),
      ...(settings.filterProfanity ? BUILTIN_ALLOWLIST : []),
    ],
    words: {},
  });

  // Custom terms first, so they win over the same word in the built-in list.
  for (const term of splitTerms(settings.terms)) {
    const { word, sub } = parseTerm(term, settings.wordMatchMethod === 'regex');
    if (word) cfg.addWord(word, custom ? { sub: replacement, case: TRUE } : { sub });
  }
  if (settings.filterProfanity) {
    // APF substitutes crap for shit, so it stays clean there
    const space = style === 'remove' ? '\\s?' : '';
    const legacy = `${space}\\b(?:${[...LEGACY, ...(substitute ? [] : ['crap'])].join('|')})\\b${space}`;
    const regex = { matchMethod: MATCH_METHODS.REGEX, repeat: FALSE, separators: FALSE };
    cfg.addWord(legacy, custom ? { ...regex, sub: replacement, case: TRUE } : { ...regex, sub: 'jerk' });
    for (const [word, options] of Object.entries(Config._defaultWords)) {
      cfg.addWord(word, custom ? { ...options, sub: replacement, case: TRUE } : { ...options });
    }
  }

  return cfg;
}

export function buildFilter(settings: ApfSettings): Filter {
  const filter = new Filter(buildConfig(settings));
  filter.init();
  return filter;
}
