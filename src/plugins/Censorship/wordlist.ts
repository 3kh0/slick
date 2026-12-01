// Ported from AdvancedProfanityFilter (src/script/lib/Wordlist.ts), GPL-3.0.
// Skipped words (bad RegExp, bad options) are collected for the plugin to log.

import { ALL_WORDS_WORDLIST_ID } from './constants.ts';
import type Config from './config.ts';
import Word from './word.ts';

export default class Wordlist {
  all: Word[] = [];
  list: string[] = [];
  regExps: RegExp[] = [];
  skipped: { word: string; reason: unknown }[] = [];

  constructor(cfg: Config, wordlistId: number) {
    // Sort the words array by longest (most-specific) first
    const sorted = Object.keys(cfg.words).toSorted((a, b) => b.length - a.length);

    sorted.forEach((wordStr) => {
      if (
        wordlistId === ALL_WORDS_WORDLIST_ID ||
        !Array.isArray(cfg.words[wordStr].lists) ||
        cfg.words[wordStr].lists?.includes(wordlistId)
      ) {
        try {
          const word = new Word(wordStr, cfg.words[wordStr], cfg);
          this.list.push(wordStr);
          this.all.push(word);
          this.regExps.push(word.regExp);
        } catch (err) {
          this.skipped.push({ word: wordStr, reason: err });
        }
      }
    });
  }

  find(value: string | number): Word | undefined {
    if (typeof value === 'string') {
      return this.all[this.list.indexOf(value)];
    }
    return this.all[value];
  }
}
