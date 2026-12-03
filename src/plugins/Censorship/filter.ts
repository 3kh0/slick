// Ported from AdvancedProfanityFilter (src/script/lib/Filter.ts), GPL-3.0.
// Applies the compiled wordlist with one of three filter methods (censor,
// substitute, remove), honoring the allowlist, case preservation and APF's
// capture-group conventions for boundaries. The stats counter stayed behind.

import { FILTER_METHODS, MATCH_METHODS, ALL_WORDS_WORDLIST_ID, FALSE } from './constants.ts';
import type Config from './config.ts';
import type { WordOptions } from './config.ts';
import Word from './word.ts';
import Wordlist from './wordlist.ts';

type MatchData = {
  word: Word | undefined;
  string: string;
  match: string;
  matchStartIndex: number;
  captureGroups: string[];
  internalCaptureGroups: boolean;
};

// stable per word so every surface and re-render shows the same choice (upstream picks at random)
function pickFor(match: string, subs: string[]): string {
  if (subs.length <= 1) return subs[0];
  let hash = 0;
  for (const char of match.toLowerCase()) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  return subs[hash % subs.length];
}

export default class Filter {
  allowlist: string[] = [];
  cfg: Config;
  iAllowlist: string[] = [];
  wordlistId: number;
  wordlists: Record<number, Wordlist> = {};

  constructor(cfg: Config) {
    this.cfg = cfg;
    this.wordlistId = cfg.wordlistId == null ? ALL_WORDS_WORDLIST_ID : cfg.wordlistId;
  }

  buildWordlist(wordlistId: number | false, rebuild = false): number {
    if (wordlistId === false) {
      wordlistId = this.wordlistId;
    }

    // Generate a new wordlist if required
    if (rebuild || !this.wordlists[wordlistId]) {
      this.wordlists[wordlistId] = new Wordlist(this.cfg, wordlistId);
    }

    return wordlistId;
  }

  checkAllowlist(match: string, string: string, matchStartIndex: number, word: Word): boolean {
    const allowlistLength = this.allowlist.length;
    const iAllowlistLength = this.iAllowlist.length;

    if (allowlistLength || iAllowlistLength) {
      // Check for exact/whole match (match case)
      if (allowlistLength && this.allowlist.includes(match)) {
        return true;
      }

      // Check for exact/whole match (case insensitive)
      if (iAllowlistLength && this.iAllowlist.includes(match.toLowerCase())) {
        return true;
      }

      // Check for partial match (match may not contain the full allowlisted word)
      if (word.matchMethod === MATCH_METHODS.PARTIAL) {
        const wordOptions: WordOptions = {
          matchMethod: MATCH_METHODS.WHOLE,
          repeat: FALSE,
          separators: FALSE,
          sub: '',
        };
        const wholeWordRegExp = new Word(match, wordOptions, this.cfg).regExp;

        let result: RegExpExecArray | null;
        while ((result = wholeWordRegExp.exec(string)) !== null) {
          const resultMatch = result.length == 4 ? (result[2] as string) : result[0];
          const resultIndex = result.length == 4 ? result.index + result[1].length : result.index;
          // Make sure this is the match we want to check
          if (resultIndex <= matchStartIndex && resultIndex + resultMatch.length >= matchStartIndex + match.length) {
            if (allowlistLength && this.allowlist.includes(resultMatch)) {
              return true;
            }
            if (iAllowlistLength && this.iAllowlist.includes(resultMatch.toLowerCase())) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  init(wordlistId: number | false = false) {
    this.iAllowlist = this.cfg.iWordAllowlist;
    this.allowlist = this.cfg.wordAllowlist;
    this.wordlistId = this.cfg.wordlistId == null ? ALL_WORDS_WORDLIST_ID : this.cfg.wordlistId;
    this.buildWordlist(wordlistId);
  }

  matchData(wordlist: Wordlist, index: number, match: string, args: unknown[]): MatchData {
    const word = wordlist.find(index);
    const string = String(args[args.length - 1]);
    const matchStartIndex = Number(args[args.length - 2]);
    const captureGroups = args.slice(0, -2).map((group) => String(group ?? ''));

    // (boundary)(match)(boundary): Used internally for several types of matches:
    // - Remove Filter
    // - Unicode word boundaries (workaround)
    // - Edge punctuation
    const internalCaptureGroups = captureGroups.length > 0 && word?.matchMethod !== MATCH_METHODS.REGEX;
    if (internalCaptureGroups) {
      match = captureGroups[1];
    }

    return {
      word,
      string,
      match,
      matchStartIndex,
      captureGroups,
      internalCaptureGroups,
    };
  }

  rebuildWordlists() {
    Object.keys(this.wordlists).forEach((key) => {
      this.buildWordlist(parseInt(key), true);
    });
  }

  replaceText(str: string, wordlistId: number | false = false): string {
    wordlistId = this.buildWordlist(wordlistId);
    const wordlist = this.wordlists[wordlistId];
    if (!wordlist?.regExps.length) return str;

    switch (this.cfg.filterMethod) {
      case FILTER_METHODS.OFF:
      case FILTER_METHODS.CENSOR:
        wordlist.regExps.forEach((regExp, index) => {
          str = str.replace(regExp, (originalMatch: string, ...args: unknown[]): string => {
            const { word, string, match, matchStartIndex, captureGroups, internalCaptureGroups } = this.matchData(
              wordlist,
              index,
              originalMatch,
              args,
            );
            if (!word) return originalMatch;
            if (this.checkAllowlist(match, string, matchStartIndex, word)) {
              return match;
            } // Check for allowlisted match

            // Handle Unicode matches (including emojis)
            let processedMatch = match;
            const unicodeMatch = word.unicode || Word.containsDoubleByte(match);
            if (unicodeMatch) processedMatch = match.replace(Word.emojiRegExp, this.cfg.censorCharacter);

            let censoredString = this.mask(processedMatch, /\s/.test(word.value));

            if (internalCaptureGroups) {
              censoredString = captureGroups[0] + censoredString + captureGroups[2];
            }
            return censoredString;
          });
        });
        break;
      case FILTER_METHODS.SUBSTITUTE:
        wordlist.regExps.forEach((regExp, index) => {
          str = str.replace(regExp, (originalMatch: string, ...args: unknown[]): string => {
            const { word, string, match, matchStartIndex, captureGroups, internalCaptureGroups } = this.matchData(
              wordlist,
              index,
              originalMatch,
              args,
            );
            if (!word) return originalMatch;
            if (this.checkAllowlist(match, string, matchStartIndex, word)) {
              return match;
            } // Check for allowlisted match
            let sub = pickFor(match, word.subs);

            // Support backreferences for REGEX match method (only checks for 1 capture group)
            if (word.matchMethod == MATCH_METHODS.REGEX && captureGroups.length && word.sub.includes('\\1')) {
              // Use captureGroup.toLowerCase() when not preserving case
              captureGroups.forEach((captureGroup, i) => {
                sub = sub.replace(`\\${i + 1}`, this.cfg.preserveCase ? captureGroup : captureGroup.toLowerCase());
              });

              if (this.cfg.substitutionMark) sub = '[' + sub + ']';
              return sub;
            }

            // Make substitution match case of original match
            if (word.case == FALSE && this.cfg.preserveCase) {
              if (Word.allUpperCase(match)) {
                sub = sub.toUpperCase();
              } else if (Word.eachWordCapitalized(match)) {
                sub = Word.capitalizeEachWord(sub);
              } else if (Word.firstCapitalized(match)) {
                sub = Word.capitalizeFirst(sub);
              }
            }

            if (this.cfg.substitutionMark) {
              sub = '[' + sub + ']';
            }

            if (internalCaptureGroups) {
              sub = captureGroups[0] + sub + captureGroups[2];
            }
            return sub;
          });
        });
        break;
      case FILTER_METHODS.REMOVE:
        wordlist.regExps.forEach((regExp, index) => {
          str = str.replace(regExp, (originalMatch: string, ...args: unknown[]): string => {
            const { word, string, match, matchStartIndex, captureGroups, internalCaptureGroups } = this.matchData(
              wordlist,
              index,
              originalMatch,
              args,
            );
            if (!word) return originalMatch;
            if (this.checkAllowlist(match.trim(), string, matchStartIndex, word)) {
              return match;
            } // Check for allowlisted match

            // Filter
            if (internalCaptureGroups) {
              if (Word.whitespaceRegExp.test(captureGroups[0]) && Word.whitespaceRegExp.test(captureGroups[2])) {
                // If both surrounds are whitespace (only need 1)
                return captureGroups[0];
              } else if (Word.nonWordRegExp.test(captureGroups[0]) || Word.nonWordRegExp.test(captureGroups[2])) {
                // If there is more than just whitespace (ex. ',')
                return (captureGroups[0] + captureGroups[2]).trim();
              } else {
                return '';
              }
            } else {
              // Don't remove both leading and trailing whitespace
              if (Word.whitespaceRegExp.test(match[0]) && Word.whitespaceRegExp.test(match[match.length - 1])) {
                return match[0];
              } else {
                return '';
              }
            }
          });
        });
        break;
    }

    return str;
  }

  /** Censor `match`; a multi-word term keeps its spaces when there is no fixed length. */
  mask(match: string, keepSpaces: boolean): string {
    const { censorCharacter, censorFixedLength, preserveFirst, preserveLast } = this.cfg;
    if (keepSpaces && censorFixedLength <= 0) {
      const last = match.length - 1;
      return match.replace(/\S/g, (char, index: number) =>
        (preserveFirst && index === 0) || (preserveLast && index === last) ? char : censorCharacter,
      );
    }
    const length = censorFixedLength > 0 ? censorFixedLength : match.length;
    const fill = (count: number) => censorCharacter.repeat(Math.max(0, count));
    if (preserveFirst && preserveLast && length > 1) return match[0] + fill(length - 2) + match.slice(-1);
    if (preserveFirst) return match[0] + fill(length - 1);
    if (preserveLast) return fill(length - 1) + match.slice(-1);
    return fill(length);
  }
}
