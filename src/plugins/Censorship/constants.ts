// Ported from AdvancedProfanityFilter (src/script/lib/Constants.ts), GPL-3.0.
// Only the constants the word engine needs; logging/stats stayed behind.

export const ALL_WORDS_WORDLIST_ID = 0;
export const FALSE = 0;
export const TRUE = 1;

export const FILTER_METHODS = { CENSOR: 0, SUBSTITUTE: 1, REMOVE: 2, OFF: 3 } as const;
export const MATCH_METHODS = { EXACT: 0, PARTIAL: 1, WHOLE: 2, REGEX: 3 } as const;

export type FilterMethodId = (typeof FILTER_METHODS)[keyof typeof FILTER_METHODS];
export type MatchMethodId = (typeof MATCH_METHODS)[keyof typeof MATCH_METHODS];
