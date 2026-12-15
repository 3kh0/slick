import fs from 'node:fs';
import path from 'node:path';
export type Reference = { kind: 'component' | 'thunk'; name: string; file: string; line: number };

const GENERIC = String.raw`(?:<[^()]*?>)?`;
const CALL_ARG = String.raw`\(\s*['"\x60]([A-Za-z_$][\w$]*)['"\x60]`;
const PATTERNS: [Reference['kind'], RegExp][] = [
  [
    'component',
    new RegExp(
      String.raw`\b(?:patchComponent|getComponent|waitForComponent|lazyComponent|getRenderedComponent|waitForRenderedComponent)${GENERIC}${CALL_ARG}`,
      'g',
    ),
  ],
  ['component', /\bpatchComponent(?:<[^()]*?>)?\(\s*\{[^}]*?\bdisplayName\s*:\s*['"]([A-Za-z_$][\w$]*)['"]/g],
  [
    'thunk',
    new RegExp(String.raw`\b(?:dispatchThunk|patchThunk|getThunkCreator|waitForThunk)${GENERIC}${CALL_ARG}`, 'g'),
  ],
];

export function referencesIn(source: string, file: string): Reference[] {
  const refs: Reference[] = [];
  for (const [kind, pattern] of PATTERNS) {
    for (const m of source.matchAll(pattern)) {
      const line = source.slice(0, m.index).split('\n').length;
      refs.push({ kind, name: m[1], file, line });
    }
  }
  return refs;
}

export function collectReferences(root: string, dirs: string[]): Reference[] {
  const refs: Reference[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.tsx?$/.test(entry.name) && !/\.(test|generated)\.ts$/.test(entry.name)) {
        refs.push(...referencesIn(fs.readFileSync(file, 'utf8'), path.relative(root, file)));
      }
    }
  };
  for (const dir of dirs) walk(path.join(root, dir));
  return refs;
}

// A name counts as an identifier, or as a string only where Slack names things (displayName, thunk name, fetcher).
export function missingReferences(refs: Reference[], sources: Iterable<string>): Reference[] {
  const names = [...new Set(refs.map((ref) => ref.name))];
  if (!names.length) return [];
  const alt = names.map((name) => name.replace(/\$/g, '\\$')).join('|');
  const pattern = new RegExp(
    `(?:displayName\\s*[=:]\\s*|\\bname\\s*:\\s*|\\)\\(\\s*)["'\x60](${alt})["'\x60]|(?<![\\w$"'\x60])(${alt})(?=[\\s,;:()=.?}\\]])`,
    'g',
  );
  const seen = new Set<string>();
  for (const source of sources) {
    for (const m of source.matchAll(pattern)) seen.add(m[1] ?? m[2]);
    if (seen.size === names.length) break;
  }
  return refs.filter((ref) => !seen.has(ref.name));
}
