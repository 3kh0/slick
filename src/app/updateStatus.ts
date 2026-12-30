import type { ChangelogRelease } from '../shared/changelog.ts';

export type UpdateStatus = {
  state: 'idle' | 'available' | 'downloading' | 'ready' | 'error';
  latestBuild?: number;
  title?: string;
  detail?: string;
  percent?: number;
  /** A code-only update needs no new app download. */
  kind?: 'code' | 'full';
  size?: number;
  notes?: ChangelogRelease[];
};

export type UpdateCheck = { state: 'unsupported' | 'error' | 'latest' | 'available'; message: string };

export function formatUpdateSize(bytes: number): string {
  if (Number.isFinite(bytes) && bytes >= 1023.5 * 1024 * 1024) {
    return `${(bytes / 1024 / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 * 1024 ? 1 : 0)} GB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
