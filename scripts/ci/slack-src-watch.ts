import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../lib/paths.ts';
import { downloadAll, fetchClientPage, parseClientPage } from '../slackSrc/cdn.ts';
import { collectReferences, missingReferences, type Reference } from '../slackSrc/check.ts';

export const ISSUE_MARKER = '<!-- slick-slack-src-watch -->';

export function missingKey(missing: Reference[]): string {
  return [...new Set(missing.map((ref) => `${ref.kind}:${ref.name}`))].toSorted().join(',');
}

export function extractFingerprint(body: string): string | null {
  return /<!-- slick-missing:([^>]*) -->/.exec(body)?.[1] ?? null;
}

export function formatIssueTitle(build: string, missing: Reference[]): string {
  const count = new Set(missing.map((ref) => `${ref.kind}:${ref.name}`)).size;
  return `Slack update broke ${count} patched ${count === 1 ? 'symbol' : 'symbols'} (${build})`;
}

export function formatIssueBody(build: string, missing: Reference[], totalNames: number): string {
  const bySymbol = new Map<string, { kind: Reference['kind']; name: string; refs: Reference[] }>();
  for (const ref of missing) {
    const key = `${ref.kind}:${ref.name}`;
    const group = bySymbol.get(key) ?? { kind: ref.kind, name: ref.name, refs: [] };
    group.refs.push(ref);
    bySymbol.set(key, group);
  }

  const ordered = [...bySymbol.values()].toSorted((a, b) => a.name.localeCompare(b.name));
  const lines = [
    ISSUE_MARKER,
    `<!-- slick-missing:${missingKey(missing)} -->`,
    `Slack build \`${build}\` is missing **${ordered.length}** of **${totalNames}** component/thunk names Slick references:`,
    '',
  ];

  for (const group of ordered) {
    const locations = group.refs.map((ref) => `\`${ref.file}:${ref.line}\``).join(', ');
    lines.push(`- \`${group.name}\` (${group.kind}) — ${locations}`);
  }

  lines.push('', 'Reproduce locally:', '```sh', 'bun run slack-src fetch && bun run slack-src check', '```');
  return lines.join('\n');
}

function* chunkSources(dir: string, files: string[]) {
  for (const file of files) {
    yield fs.readFileSync(path.join(dir, file), 'utf8');
  }
}

async function main() {
  const html = await fetchClientPage();
  const page = parseClientPage(html);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slick-slack-src-watch-'));

  try {
    const download = await downloadAll(page, tmp);
    if (download.failed.length) {
      throw new Error(
        `incomplete download for ${page.build}: ${download.failed.length}/${page.files.length} chunks failed`,
      );
    }

    const { refs } = collectReferences(ROOT, ['src/app', 'src/plugins']);
    const missing = missingReferences(refs, chunkSources(tmp, page.files));
    const totalNames = new Set(refs.map((ref) => ref.name)).size;
    const missingNames = new Set(missing.map((ref) => ref.name)).size;
    const key = missingKey(missing);

    console.log(`${page.build}: ${totalNames - missingNames}/${totalNames} names Slick uses appear in this build`);
    for (const ref of missing) console.log(`  ${ref.file}:${ref.line}  ${ref.kind} ${ref.name}`);

    const reportPath = process.env.SLICK_WATCH_REPORT || path.join(os.tmpdir(), 'slack-src-watch-report.md');
    if (missing.length) fs.writeFileSync(reportPath, formatIssueBody(page.build, missing, totalNames));

    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(
        process.env.GITHUB_OUTPUT,
        [
          `build=${page.build}`,
          `missing_count=${missingNames}`,
          `missing_key=${key}`,
          `issue_title=${missing.length ? formatIssueTitle(page.build, missing) : ''}`,
          `report_path=${missing.length ? reportPath : ''}`,
          '',
        ].join('\n'),
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`slack-src-watch: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
