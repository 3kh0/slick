import fs from 'node:fs';
import path from 'node:path';
import { CONNECTED, RENAMED_COMPONENTS } from '../../src/app/slack/renamedComponents.ts';

export type Reference = { kind: 'component' | 'thunk'; name: string; file: string; line: number };

const CALL =
  /\b(?:(patchComponent|getComponent|waitForComponent|lazyComponent|getRenderedComponent|waitForRenderedComponent)|dispatchThunk|patchThunk|getThunkCreator|waitForThunk(?:Creator)?)(?=\s*[<(])/g;
const NAME = /^[A-Za-z_$][\w$]*$/;
const STRING = /(['"\x60])((?:\\.|(?!\1)[^\\])*)\1/g;

function skipGeneric(source: string, at: number): number {
  if (source[at] !== '<') return at;
  let depth = 0;
  for (let i = at; i < source.length; i++) {
    if (source[i] === '<') depth++;
    else if (source[i] === '>' && source[i - 1] !== '=' && --depth === 0) return i + 1;
  }
  return at;
}

const strings = (text: string) => [...text.matchAll(STRING)].map((m) => m[2]).filter((name) => NAME.test(name));

// The names an array literal, or the const holding one, gives.
function arrayNames(source: string, expression: string): string[] {
  if (expression.startsWith('[')) return strings(expression.slice(0, expression.indexOf(']')));
  const constant = /^[\w$]+/.exec(expression)?.[0];
  const literal =
    constant && new RegExp(String.raw`\bconst ${constant.replace(/\$/g, '\\$')}\b[^=;]*=\s*(\[[^\]]*\])`).exec(source);
  return literal ? strings(literal[1]) : [];
}

function variableNames(source: string, name: string, before: number): string[] {
  const loop = new RegExp(String.raw`\bfor \(const ${name.replace(/\$/g, '\\$')} of\s+`, 'g');
  const nearest = [...source.slice(0, before).matchAll(loop)].at(-1);
  return nearest ? arrayNames(source, source.slice(nearest.index + nearest[0].length)) : [];
}

export type Scan = { refs: Reference[]; unresolved: Omit<Reference, 'name'>[] };

export function scanReferences(source: string, file: string): Scan {
  const scan: Scan = { refs: [], unresolved: [] };
  for (const m of source.matchAll(CALL)) {
    if (/\bfunction\s+$/.test(source.slice(0, m.index))) continue;
    const kind = m[1] ? 'component' : 'thunk';
    const line = source.slice(0, m.index).split('\n').length;
    let at = m.index + m[0].length;
    at += /^\s*/.exec(source.slice(at))![0].length;
    at = skipGeneric(source, at);
    const arg = /^\s*\(\s*/.exec(source.slice(at));
    if (!arg) continue;
    const rest = source.slice(at + arg[0].length);
    const literal = /^(['"\x60])([A-Za-z_$][\w$]*|Connect\([A-Za-z_$][\w$]*\))\1/.exec(rest);
    const variable = /^([A-Za-z_$][\w$]*)\s*[,)]/.exec(rest);
    const matcher = /^\{[^}]*?\bdisplayName\s*:\s*['"]([A-Za-z_$][\w$]*)['"]/.exec(rest);
    const ternary = /^[^,()]*\?\s*(['"][\w$]+['"]\s*:\s*['"][\w$]+['"])/.exec(rest);
    const names = literal
      ? [literal[2].replace(CONNECTED, '$1')]
      : rest.startsWith('[')
        ? arrayNames(source, rest)
        : matcher
          ? [matcher[1]]
          : ternary
            ? strings(ternary[1])
            : variable
              ? variableNames(source, variable[1], m.index)
              : [];
    for (const name of names) scan.refs.push({ kind, name, file, line });
    if (!names.length) scan.unresolved.push({ kind, file, line });
  }
  return scan;
}

export function collectReferences(root: string, dirs: string[]): Scan {
  const all: Scan = { refs: [], unresolved: [] };
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.tsx?$/.test(entry.name) && !/\.(test|generated)\.ts$/.test(entry.name)) {
        const { refs, unresolved } = scanReferences(fs.readFileSync(file, 'utf8'), path.relative(root, file));
        all.refs.push(...refs);
        all.unresolved.push(...unresolved);
      }
    }
  };
  for (const dir of dirs) walk(path.join(root, dir));
  return all;
}

// A name counts as an identifier, or as a string only where Slack names things (displayName, thunk name, fetcher).
export function missingReferences(refs: Reference[], sources: Iterable<string>): Reference[] {
  const wanted = new Set(refs.map((ref) => ref.name));
  const renamed = [...RENAMED_COMPONENTS].filter(([, old]) => wanted.has(old)).map(([current]) => current);
  const names = [...new Set([...wanted, ...renamed])];
  if (!wanted.size) return [];
  const alt = names.map((name) => name.replace(/\$/g, '\\$')).join('|');
  const pattern = new RegExp(
    `(?:displayName\\s*[=:]\\s*|\\bname\\s*:\\s*|\\)\\(\\s*)["'\x60](${alt})["'\x60]|(?<![\\w$"'\x60])(${alt})(?=[\\s,;:()=.?}\\]])`,
    'g',
  );
  const seen = new Set<string>();
  for (const source of sources) {
    for (const m of source.matchAll(pattern)) {
      const name = m[1] ?? m[2]!;
      seen.add(RENAMED_COMPONENTS.get(name) ?? name);
    }
    if ([...wanted].every((name) => seen.has(name))) break;
  }
  return refs.filter((ref) => !seen.has(ref.name));
}
