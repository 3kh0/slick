import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'Censorship';
export const pluginName = 'Censorship';
export const description =
  'There is no war in Ba Sing Se. Substitute, censor or remove profanity and blocked terms, powered by a port of the Advanced Profanity Filter extension.';
export const category: PluginCategory = 'messages';
export const defaultEnabled = false;

export const settings = {
  filterMethod: {
    type: 'select',
    label: 'Filter method',
    description: 'How matched words are handled',
    default: 'substitute',
    options: [
      { value: 'substitute', label: 'Substitute' },
      { value: 'censor', label: 'Censor' },
      { value: 'remove', label: 'Remove' },
    ],
  },
  filterProfanity: {
    type: 'boolean',
    label: 'Filter common English profanity',
    description:
      "Use Advanced Profanity Filter's built-in wordlist of common English swear words, with its own substitutions and match options",
    default: true,
  },
  terms: {
    type: 'text',
    label: 'Blocked terms',
    description:
      'Custom terms, separated by commas or newlines. Optional substitution after = (several with ;;). Overrides the same built-in word.',
    default: '',
  },
  allowlist: {
    type: 'text',
    label: 'Allowlist',
    description: 'Words to never filter, separated by commas or newlines (case-insensitive)',
    default: '',
  },
  wordMatchMethod: {
    type: 'select',
    label: 'Match method for custom terms',
    description:
      'Exact matches whole words, partial matches inside larger words, whole matches the word plus affixes, regex uses your term as a pattern',
    default: 'exact',
    options: [
      { value: 'exact', label: 'Exact' },
      { value: 'partial', label: 'Partial' },
      { value: 'whole', label: 'Whole' },
      { value: 'regex', label: 'RegExp' },
    ],
  },
  wordRepeat: {
    type: 'boolean',
    label: 'Match repeated characters',
    description: 'For custom terms: also match "daaamn"-style repeats',
    default: false,
  },
  wordSeparators: {
    type: 'boolean',
    label: 'Match separators',
    description: 'For custom terms: also match words split by spaces, dashes and underscores',
    default: false,
  },
  defaultSubstitution: {
    type: 'text',
    label: 'Default substitution',
    description: 'Used for custom terms without one of their own',
    default: 'censored',
  },
  preserveCase: {
    type: 'boolean',
    label: 'Preserve case',
    description: 'Substitutions copy the case of the original word',
    default: true,
  },
  substitutionMark: {
    type: 'boolean',
    label: 'Mark substitutions',
    description: 'Wrap substituted words in [brackets]',
    default: false,
  },
  censorCharacter: {
    type: 'text',
    label: 'Censor character',
    description: 'The character censored words are masked with',
    default: '*',
  },
  censorFixedLength: {
    type: 'number',
    label: 'Fixed censor length',
    description: 'Censored words become this many characters; 0 keeps the original length',
    default: 0,
    min: 0,
  },
  keepFirstLetter: {
    type: 'boolean',
    label: 'Keep first letter',
    description: 'In censor mode, show the first letter of a censored word',
    default: true,
  },
  keepLastLetter: {
    type: 'boolean',
    label: 'Keep last letter',
    description: 'In censor mode, show the last letter of a censored word',
    default: false,
  },
} as const satisfies SettingsSchema;
