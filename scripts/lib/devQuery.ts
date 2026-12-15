import type { ConsoleEntry, DevEvent } from './devState.ts';

const UNITS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000 };

export function parseSince(value: string, now = Date.now()): number {
  const relative = /^(\d+)([smh])$/.exec(value);
  if (relative) return now - Number(relative[1]) * UNITS[relative[2]];
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new Error(`can't read "${value}" as a time; use e.g. 90s, 5m or an ISO time`);
  return time;
}

const PROBLEMS = new Set(['error', 'exception', 'assert', 'warning']);

export type LogFilter = { since?: number; errors?: boolean; all?: boolean };

export function selectLogs(entries: ConsoleEntry[], filter: LogFilter): ConsoleEntry[] {
  return entries.filter((e) => {
    if (filter.since !== undefined && Date.parse(e.t) < filter.since) return false;
    if (filter.errors) return PROBLEMS.has(e.level);
    return filter.all || PROBLEMS.has(e.level) || e.text.startsWith('[slick]');
  });
}

export function formatLog(e: ConsoleEntry): string {
  const time = new Date(e.t).toTimeString().slice(0, 8);
  return `${time} ${e.level.padEnd(9)} ${e.text}`;
}

export type ChangeOutcome =
  | { status: 'pending' }
  | { status: 'none' }
  | { status: 'ignored' }
  | { status: 'applied'; how: string }
  | { status: 'failed'; message: string };

export function changeOutcome(events: DevEvent[], since: number): ChangeOutcome {
  const recent = (e: DevEvent) => Date.parse(e.t) >= since;
  if (!events.some((e) => (e.type === 'change' || e.type === 'change-ignored') && recent(e))) return { status: 'none' };
  // An edit that needs no rebuild must not hide an earlier one that failed or is still going.
  const start = events.findLastIndex((e) => e.type === 'change');
  if (start < 0) return { status: 'ignored' };
  const outcome = outcomeAfter(events.slice(start + 1));
  return outcome.status === 'applied' && !recent(events[start]) ? { status: 'ignored' } : outcome;
}

function outcomeAfter(events: DevEvent[]): ChangeOutcome {
  let waitingFor: 'hot' | 'ready' | null = null;
  let how = 'reload';
  let rebuilt = false;
  const plugins = new Set<string>();
  for (const event of events) {
    if (event.type === 'build-failed') return { status: 'failed', message: String(event.message ?? 'build failed') };
    if (event.type === 'hot-failed') return { status: 'failed', message: String(event.text ?? 'hot reload failed') };
    if (event.type === 'hot-sent') {
      waitingFor = 'hot';
      for (const id of (event.plugins as string[]) ?? []) plugins.add(id);
    } else if (event.type === 'reload-sent' || event.type === 'restart') {
      waitingFor = 'ready';
      how = event.type === 'restart' ? 'restart' : 'reload';
    } else if ((event.type === 'hot' || event.type === 'rebuilt') && waitingFor === 'hot') {
      if (event.type === 'rebuilt') rebuilt = true;
      else plugins.delete(String(event.plugin));
      if (rebuilt && !plugins.size) return { status: 'applied', how: 'hot reload' };
    } else if (event.type === 'ready' && waitingFor === 'ready') {
      return { status: 'applied', how };
    }
  }
  return { status: 'pending' };
}
