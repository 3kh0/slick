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
  const start = events.findLastIndex((e) => e.type === 'change' && recent(e));
  if (start < 0) return { status: events.some((e) => e.type === 'change-ignored' && recent(e)) ? 'ignored' : 'none' };

  let waitingFor: 'hot' | 'ready' | null = null;
  let how = 'reload';
  const plugins = new Set<string>();
  for (const event of events.slice(start + 1)) {
    if (event.type === 'build-failed') return { status: 'failed', message: String(event.message ?? 'build failed') };
    if (event.type === 'hot-failed') return { status: 'failed', message: String(event.text ?? 'hot reload failed') };
    if (event.type === 'hot-sent') {
      waitingFor = 'hot';
      for (const id of (event.plugins as string[]) ?? []) plugins.add(id);
    } else if (event.type === 'reload-sent' || event.type === 'restart') {
      waitingFor = 'ready';
      how = event.type === 'restart' ? 'restart' : 'reload';
    } else if (event.type === 'hot' && waitingFor === 'hot') {
      plugins.delete(String(event.plugin));
      if (!plugins.size) return { status: 'applied', how: 'hot reload' };
    } else if (event.type === 'ready' && waitingFor === 'ready') {
      return { status: 'applied', how };
    }
  }
  return { status: 'pending' };
}
