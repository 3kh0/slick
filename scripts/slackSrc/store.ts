import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/paths.ts';

export const STORE = path.join(ROOT, 'work', 'slack-src');

export type BuildMeta = {
  build: string;
  source: 'cdn' | 'app';
  fetchedAt: string;
  chunks: number;
  modules: number;
  bytes: number;
  partial?: boolean;
};

export const buildDir = (build: string) => path.join(STORE, build);
export const modulesDir = (build: string) => path.join(buildDir(build), 'modules');
export const chunksDir = (build: string) => path.join(buildDir(build), 'chunks');
const metaFile = (build: string) => path.join(buildDir(build), 'meta.json');

// Ids hold `/` and `+` and can differ only by case, which case-insensitive disks would merge.
export const moduleFileName = (id: string) =>
  `${encodeURIComponent(id)
    .replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase())
    .replace(/[A-Z]/g, (c) => `,${c.toLowerCase()}`)}.js`;
export const moduleFile = (build: string, id: string) => path.join(modulesDir(build), moduleFileName(id));

export function readMeta(build: string): BuildMeta | null {
  try {
    return JSON.parse(fs.readFileSync(metaFile(build), 'utf8'));
  } catch {
    return null;
  }
}

export function writeMeta(meta: BuildMeta): void {
  fs.writeFileSync(metaFile(meta.build), `${JSON.stringify(meta, null, 2)}\n`);
}

const buildNumber = (build: string) => Number(/(\d+)/.exec(build)?.[1] ?? 0);

// Newest release first, a complete build before a partial one.
export function listBuilds(): BuildMeta[] {
  let names: string[];
  try {
    names = fs.readdirSync(STORE);
  } catch {
    return [];
  }
  return names
    .map(readMeta)
    .filter((meta): meta is BuildMeta => meta !== null)
    .toSorted((a, b) => buildNumber(b.build) - buildNumber(a.build) || Number(!!a.partial) - Number(!!b.partial));
}

export function resolveBuild(name?: string): string {
  if (name) {
    if (!readMeta(name))
      throw new Error(`no build ${name} in ${path.relative(ROOT, STORE)}; see: bun run slack-src list`);
    return name;
  }
  const newest = listBuilds()[0];
  if (!newest) throw new Error('no Slack builds fetched yet; run: bun run slack-src fetch');
  return newest.build;
}

export function prune(keep: number): string[] {
  const old = listBuilds().slice(keep);
  for (const meta of old) fs.rmSync(buildDir(meta.build), { recursive: true, force: true });
  return old.map((meta) => meta.build);
}
