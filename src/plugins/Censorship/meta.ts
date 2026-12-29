import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'Censorship';
export const pluginName = 'Censorship';
export const description = 'There is no war in Ba Sing Se.';
export const category: PluginCategory = 'messages';
export const authors = ['rowan', 'jeremy'] as const;
export const defaultEnabled = false;

export const settings = {
  filterProfanity: {
    type: 'boolean',
    label: 'Filter common English profanity',
    description:
      "Add Advanced Profanity Filter's built-in list of common English swear words, which also catches stretched and spaced-out spellings",
    default: false,
  },
  terms: {
    type: 'text',
    label: 'Blocked terms',
    description:
      'Custom terms, separated by commas or newlines. With Substitute words, add a substitution after = (=> for RegExp terms; several with ;;).',
    default: 'job, employment',
  },
  style: {
    type: 'select',
    label: 'Blocking style',
    description: 'How matched terms are replaced',
    default: 'stars',
    options: [
      { value: 'stars', label: 'Stars' },
      { value: 'hashtags', label: 'Hashtags' },
      { value: 'blocks', label: 'Unicode blocks' },
      { value: 'custom', label: 'Custom replacement' },
      { value: 'substitute', label: 'Substitute words' },
      { value: 'remove', label: 'Remove' },
    ],
  },
  replacement: {
    type: 'text',
    label: 'Custom replacement',
    description:
      'Used for every match by Custom replacement, and for terms without their own substitution by Substitute words',
    default: 'uwu',
  },
  keepFirstLetter: {
    type: 'boolean',
    label: 'Keep first letter',
    description: 'Show the first letter of a masked word',
    default: false,
  },
  keepLastLetter: {
    type: 'boolean',
    label: 'Keep last letter',
    description: 'Show the last letter of a masked word',
    default: false,
  },
  censorFixedLength: {
    type: 'number',
    label: 'Fixed mask length',
    description: 'Masked words become this many characters; 0 keeps the original length',
    default: 0,
    min: 0,
  },
  preserveCase: {
    type: 'boolean',
    label: 'Preserve case',
    description: 'With Substitute words, substitutions copy the case of the original word',
    default: true,
  },
  substitutionMark: {
    type: 'boolean',
    label: 'Mark substitutions',
    description: 'With Substitute words, wrap substitutions in [brackets]',
    default: false,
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
} as const satisfies SettingsSchema;
