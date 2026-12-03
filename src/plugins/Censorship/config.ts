// Ported from AdvancedProfanityFilter (src/script/lib/Config.ts and Word.ts
// option shape), GPL-3.0. Defaults match the extension's defaults; the default
// wordlist is carried over verbatim, substitutions included.

import { FALSE, MATCH_METHODS, TRUE, type MatchMethodId } from './constants.ts';

export interface WordOptions {
  /** Only used when constructing a Word directly; not persisted. */
  _filterMethod?: number;
  /** Match case for substitutions (not exposed as a setting; words stay case-insensitive). */
  case?: number;
  lists?: number[];
  matchMethod?: MatchMethodId;
  repeat?: number;
  separators?: number;
  sub?: string;
}

export default class Config {
  censorCharacter = '*';
  censorFixedLength = 0;
  defaultSubstitution = 'censored';
  defaultWordMatchMethod: MatchMethodId = MATCH_METHODS.EXACT;
  defaultWordRepeat = FALSE;
  defaultWordSeparators = FALSE;
  filterMethod = 1; // FILTER_METHODS.SUBSTITUTE
  iWordAllowlist: string[] = [];
  preserveCase = true;
  preserveFirst = true;
  preserveLast = false;
  substitutionMark = false;
  wordAllowlist: string[] = [];
  wordlistId = 0;
  wordlists: string[] = [];
  wordlistsEnabled = true;
  words: Record<string, WordOptions> = {};
  wordSubSeparator = ';;';

  constructor(data: Partial<Config> = {}) {
    Object.assign(this, data);
  }

  static readonly _defaultWords: Record<string, WordOptions> = {
    ass: { lists: [], matchMethod: MATCH_METHODS.EXACT, repeat: TRUE, separators: FALSE, sub: 'butt' },
    asses: { lists: [], matchMethod: MATCH_METHODS.EXACT, repeat: FALSE, separators: FALSE, sub: 'butts' },
    asshole: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'jerk',
    },
    badass: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: TRUE,
      sub: 'cool',
    },
    bastard: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'idiot',
    },
    bitch: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'bench',
    },
    cocksucker: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: TRUE,
      sub: 'suckup',
    },
    cunt: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'expletive',
    },
    dammit: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: FALSE,
      separators: TRUE,
      sub: 'dangit',
    },
    damn: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: FALSE,
      separators: FALSE,
      sub: 'dang',
    },
    dumbass: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'idiot',
    },
    fag: { lists: [], matchMethod: MATCH_METHODS.EXACT, repeat: TRUE, separators: FALSE, sub: 'gay' },
    faggot: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'gay',
    },
    fags: { lists: [], matchMethod: MATCH_METHODS.EXACT, repeat: TRUE, separators: FALSE, sub: 'gays' },
    fuck: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: TRUE,
      sub: 'freak',
    },
    goddammit: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: TRUE,
      sub: 'dangit',
    },
    hell: { lists: [], matchMethod: MATCH_METHODS.EXACT, repeat: FALSE, separators: FALSE, sub: 'heck' },
    jackass: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: TRUE,
      sub: 'jerk',
    },
    nigga: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'bruh',
    },
    nigger: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'man',
    },
    niggers: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'people',
    },
    piss: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'pee',
    },
    pissed: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'ticked',
    },
    pussies: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'softies',
    },
    pussy: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'softie',
    },
    shit: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'crap',
    },
    slut: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'tramp',
    },
    tits: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'chest',
    },
    twat: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'dumbo',
    },
    twats: {
      lists: [],
      matchMethod: MATCH_METHODS.EXACT,
      repeat: TRUE,
      separators: FALSE,
      sub: 'dumbos',
    },
    whore: {
      lists: [],
      matchMethod: MATCH_METHODS.PARTIAL,
      repeat: TRUE,
      separators: FALSE,
      sub: 'tramp',
    },
    wtf: { lists: [], matchMethod: MATCH_METHODS.EXACT, repeat: TRUE, separators: FALSE, sub: 'what' },
  };

  defaultWordOptions(): WordOptions {
    return {
      lists: [],
      matchMethod: this.defaultWordMatchMethod,
      repeat: this.defaultWordRepeat,
      separators: this.defaultWordSeparators,
      sub: '',
    };
  }

  addWord(str: string, options: WordOptions = this.defaultWordOptions()): boolean {
    str = str.trim();
    const merged: WordOptions = { ...this.defaultWordOptions(), ...options };

    if (merged.matchMethod !== MATCH_METHODS.REGEX) {
      str = str.toLowerCase();
    }

    if (Object.keys(this.words).includes(str)) {
      return false; // Already exists
    } else {
      merged.sub = merged.case === TRUE ? (merged.sub ?? '').trim() : (merged.sub ?? '').trim().toLowerCase();
      this.words[str] = merged;
      return true;
    }
  }

  sanitizeWords() {
    const sanitizedWords: Record<string, WordOptions> = {};
    Object.keys(this.words)
      .toSorted()
      .forEach((key) => {
        sanitizedWords[key.trim().toLowerCase()] = this.words[key];
      });
    this.words = sanitizedWords;
  }
}
