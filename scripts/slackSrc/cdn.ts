import fs from 'node:fs';
import path from 'node:path';

export const CLIENT_URL = 'https://app.slack.com/client';

// Slack serves an "update your browser" page to an old Chrome, so claim the current release (one every 4 weeks).
export function chromeMajor(now = Date.now()): number {
  return 140 + Math.floor((now - Date.UTC(2025, 8, 2)) / (28 * 86_400_000));
}
const USER_AGENT = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor()}.0.0.0 Safari/537.36`;

export type ClientPage = {
  build: string;
  publicPath: string;
  files: string[];
};

// The /client page's inline rspack runtime names the CDN path, the build and every async chunk.
export function parseClientPage(html: string): ClientPage {
  if (html.includes('id="deprecate_system"')) {
    throw new Error(`Slack served its "update your browser" page; the user agent's Chrome version is too old`);
  }
  const build = /cacheKey=(gantry-\d+)/.exec(html)?.[1];
  if (!build) throw new Error('no cacheKey in the page; has Slack changed how it loads its bundles?');

  const publicPath = /\bR\.p="(https:\/\/[^"]+\/)"/.exec(html)?.[1];
  if (!publicPath) throw new Error('no public path (R.p) in the page');

  const mapMatch = /var __cf=(\{[^}]*\});/.exec(html);
  if (!mapMatch) throw new Error('no chunk map (__cf) in the page');
  const hashes = JSON.parse(mapMatch[1]) as Record<string, string>;

  const template = /return\s*"([^"]*)"\+\w+\+"\."\+__cf\[\w+\]\+"([^"]*)"/.exec(html.slice(mapMatch.index));
  if (!template) throw new Error('no chunk URL template next to the chunk map');
  const [, prefix, suffix] = template;
  const extension = suffix.replace(/\?.*$/, '');

  const entries = new Set<string>();
  for (const m of html.matchAll(/["/]([\w.-]+\.[0-9a-f]{16}\.min\.js)\b/g)) {
    if (!m[1].startsWith(prefix)) entries.add(m[1]);
  }
  const chunks = Object.entries(hashes).map(([name, hash]) => `${prefix}${name}.${hash}${extension}`);
  return { build, publicPath, files: [...entries, ...chunks] };
}

export async function fetchClientPage(): Promise<string> {
  const response = await fetch(CLIENT_URL, { headers: { 'user-agent': USER_AGENT }, redirect: 'follow' });
  if (!response.ok) throw new Error(`${CLIENT_URL} returned ${response.status}`);
  return response.text();
}

async function fetchWithRetry(url: string, attempts = 3): Promise<Buffer> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      last = error;
      if (/^40[34] /.test((error as Error).message)) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (i + 1)));
    }
  }
  throw last;
}

export type DownloadResult = { downloaded: number; cached: number; failed: string[]; bytes: number };

// File names carry content hashes, so a file already on disk is current.
export async function downloadAll(
  page: ClientPage,
  dir: string,
  { concurrency = 16, onProgress }: { concurrency?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<DownloadResult> {
  fs.mkdirSync(dir, { recursive: true });
  const result: DownloadResult = { downloaded: 0, cached: 0, failed: [], bytes: 0 };
  const queue = [...page.files];
  let done = 0;
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const target = path.join(dir, file);
      try {
        const size = fs.statSync(target).size;
        if (size > 0) {
          result.cached++;
          result.bytes += size;
          onProgress?.(++done, page.files.length);
          continue;
        }
      } catch {}
      try {
        const body = await fetchWithRetry(page.publicPath + file);
        fs.writeFileSync(`${target}.tmp`, body);
        fs.renameSync(`${target}.tmp`, target);
        result.downloaded++;
        result.bytes += body.length;
      } catch {
        result.failed.push(file);
      } finally {
        onProgress?.(++done, page.files.length);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return result;
}
