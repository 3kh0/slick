import type { ScanCache, SheetEntry } from './transitions.ts';

const PATHS = /^(\d+(\.\d+)*(,\d+(\.\d+)*)*)?$/;

type Stored = { key: string; sheets: Record<string, { count: number; paths: string }> };

/** Keeps only the sheets seen this session, so hrefs from old Slack builds drop out. */
export function storedScanCache(storage: Storage, name: string, key: string): ScanCache {
  let previous: Stored['sheets'] = {};
  let written: string | null = null;
  try {
    written = storage.getItem(name);
    const value = JSON.parse(written ?? 'null') as Stored | null;
    if (value?.key === key && value.sheets) previous = value.sheets;
  } catch {}
  const current: Stored['sheets'] = {};
  let queued = false;
  const write = () => {
    queued = false;
    const value = JSON.stringify({ key, sheets: current });
    if (value === written) return;
    try {
      storage.setItem(name, value);
      written = value;
    } catch {}
  };
  return {
    get(href): SheetEntry | undefined {
      const entry = previous[href];
      if (typeof entry?.count !== 'number' || typeof entry.paths !== 'string' || !PATHS.test(entry.paths))
        return undefined;
      const paths = entry.paths ? entry.paths.split(',').map((path) => path.split('.').map(Number)) : [];
      return { count: entry.count, paths };
    },
    set(href, entry) {
      current[href] = { count: entry.count, paths: entry.paths.map((path) => path.join('.')).join(',') };
      if (!queued) {
        queued = true;
        queueMicrotask(write);
      }
    },
  };
}
