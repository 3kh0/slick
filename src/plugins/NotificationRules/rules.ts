import { RE2JS } from 're2js';
import { settings } from './meta.ts';

export const fields = {
  text: 'Message',
  sender: 'Sender',
  channel: 'Channel',
  channelName: 'Channel name',
  workspace: 'Workspace',
  conversation: 'Conversation',
  author: 'Sender type',
  mention: 'Mention',
  kind: 'Message type',
};
export const operations = {
  contains: 'contains',
  equals: 'equals',
  starts: 'starts with',
  ends: 'ends with',
  regex: 'matches regex',
};
export const actions = {
  show: 'Show normally',
  hide: 'Hide notification',
  redact: 'Hide message content',
  private: 'Hide all details',
};
export const choices = {
  conversation: { dm: 'Direct message', group: 'Group DM', private: 'Private channel', public: 'Public channel' },
  author: { person: 'Person', bot: 'Bot', app: 'App' },
  mention: { me: 'Me', here: '@here', channel: '@channel', everyone: '@everyone', group: 'User group' },
  kind: { reply: 'Thread reply', file: 'File', attachment: 'Attachment', text: 'Text' },
};

export type Field = keyof typeof fields;
export type Entity = 'sender' | 'channel' | 'workspace';
export type Condition = { field: Field; value: string; not?: boolean; op?: keyof typeof operations };
export type Group = { mode: 'all' | 'any'; items: (Group | Condition)[] };
export type Rule = {
  name: string;
  enabled: boolean;
  when: Group;
  action: keyof typeof actions;
  silent: boolean;
  stop: boolean;
};
export type Sample = {
  text: string;
  sender: string;
  channel: string;
  channelName: string;
  workspace: string[];
  conversation: string;
  author: string[];
  mention: string[];
  kind: string[];
};
export type Decision = { action: Rule['action']; silent: boolean };
export const MAX_DEPTH = 3;

export function makeRule(sender = '', channel = ''): Rule {
  const items: Condition[] = [];
  if (sender) items.push({ field: 'sender', value: sender });
  if (channel) items.push({ field: 'channel', value: channel });
  if (!items.length) items.push({ field: 'text', op: 'contains', value: '' });
  return { name: '', enabled: true, when: { mode: 'all', items }, action: 'hide', silent: false, stop: true };
}

export function isEntity(field: Field): field is Entity {
  return field === 'sender' || field === 'channel' || field === 'workspace';
}

export function options(field: Field): Record<string, string> | undefined {
  return Object.hasOwn(choices, field) ? choices[field as keyof typeof choices] : undefined;
}

type Match = (sample: Sample) => boolean;

function compileCondition({ field, value, not, op }: Condition): Match {
  if (
    !Object.hasOwn(fields, field) ||
    typeof value !== 'string' ||
    !value.trim() ||
    (not !== undefined && typeof not !== 'boolean')
  )
    throw new Error('Fill in every condition.');
  let test: (text: string) => boolean;
  if (isEntity(field)) {
    const ids = value.split(',').map((id) => id.trim());
    const prefix = { sender: /^[UWBA]/, channel: /^[CDG]/, workspace: /^[TE]/ }[field];
    if (ids.some((id) => !/^[A-Z][A-Z0-9]+$/.test(id) || !prefix.test(id)))
      throw new Error('Choose a valid ' + fields[field].toLowerCase() + ' or paste its Slack ID.');
    test = (text) => ids.includes(text);
  } else if (field === 'text' || field === 'channelName') {
    const term = value.toLowerCase();
    switch (op) {
      case 'contains':
        test = (text) => text.toLowerCase().includes(term);
        break;
      case 'equals':
        test = (text) => text.toLowerCase() === term;
        break;
      case 'starts':
        test = (text) => text.toLowerCase().startsWith(term);
        break;
      case 'ends':
        test = (text) => text.toLowerCase().endsWith(term);
        break;
      case 'regex': {
        if (value.length > 256) throw new Error('Keep regex patterns to 256 characters or fewer.');
        try {
          const re = RE2JS.compile(value, RE2JS.CASE_INSENSITIVE);
          test = (text) => re.test(text);
        } catch {
          throw new Error('Invalid regex. Use RE2 syntax without the surrounding slashes.');
        }
        break;
      }
      default:
        throw new Error('Choose a text comparison.');
    }
  } else {
    if (!Object.hasOwn(options(field)!, value)) throw new Error('Choose a valid ' + fields[field].toLowerCase() + '.');
    test = (text) => text === value;
  }
  return (sample) => {
    const candidate = sample[field];
    const result = Array.isArray(candidate) ? candidate.some(test) : test(candidate);
    return not ? !result : result;
  };
}

function compileGroup(group: Group, depth = 0): Match {
  if (depth > MAX_DEPTH || !Array.isArray(group.items) || !group.items.length || !['all', 'any'].includes(group.mode))
    throw new Error('Each group needs at least one condition.');
  const checks = group.items.map((item) => ('items' in item ? compileGroup(item, depth + 1) : compileCondition(item)));
  return group.mode === 'all'
    ? (sample) => checks.every((check) => check(sample))
    : (sample) => checks.some((check) => check(sample));
}

export type Trace = 'Disabled' | 'Skipped' | 'No match' | 'Matched';
export function compile(rules: Rule[]) {
  if (!Array.isArray(rules)) throw new Error('Expected a list of notification rules.');
  const entries = rules.map((rule, index) => {
    try {
      if (typeof rule.name !== 'string') throw new Error('Invalid rule name.');
      if (
        !Object.hasOwn(actions, rule.action) ||
        [rule.enabled, rule.silent, rule.stop].some((flag) => typeof flag !== 'boolean')
      )
        throw new Error('Invalid action or rule settings.');
      return { rule, matches: compileGroup(rule.when) };
    } catch (error) {
      throw new Error('Rule ' + (index + 1) + ' · ' + (error instanceof Error ? error.message : 'Invalid rule.'), {
        cause: error,
      });
    }
  });
  return (sample: Sample, trace?: Trace[]): Decision => {
    let action: Rule['action'] = 'show';
    let silent = false;
    let stopped = false;
    for (const entry of entries) {
      const { rule } = entry;
      if (stopped && !trace) break;
      const status = !rule.enabled ? 'Disabled' : stopped ? 'Skipped' : entry.matches(sample) ? 'Matched' : 'No match';
      trace?.push(status);
      if (status !== 'Matched') continue;
      silent ||= rule.silent;
      if (rule.action === 'hide' || rule.action === 'private' || (rule.action === 'redact' && action === 'show'))
        action = rule.action;
      stopped = rule.stop || action === 'hide';
    }
    return { action, silent: silent && action !== 'hide' };
  };
}

export function encode(rules: Rule[]) {
  const json = JSON.stringify(rules);
  if (json.length > settings.rules.maxLength) throw new Error('Rules are too large to save. Shorten or remove a rule.');
  compile(rules);
  return json;
}

export function describe({ action, silent }: Decision) {
  if (action === 'show' && silent) return 'Show silently';
  return actions[action] + (silent && action !== 'hide' ? ' · Silent' : '');
}
