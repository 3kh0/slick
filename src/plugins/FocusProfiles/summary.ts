import { pageLabel, type Profile, type RuleKind, type SidebarPage, type Window } from './rules.ts';

export type DayPreset = 'everyday' | 'weekdays' | 'weekends' | 'custom';

export const DAY_PRESETS: { value: Exclude<DayPreset, 'custom'>; label: string; days: number[] }[] = [
  { value: 'everyday', label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
  { value: 'weekdays', label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  { value: 'weekends', label: 'Weekends', days: [0, 6] },
];

export const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const NOUNS: Record<RuleKind, [string, string]> = {
  section: ['section', 'sections'],
  channel: ['channel', 'channels'],
  person: ['person', 'people'],
  mpim: ['group DM', 'group DMs'],
};
const ORDER: RuleKind[] = ['section', 'channel', 'person', 'mpim'];

const sortedDays = (days: readonly number[]) => [...new Set(days)].toSorted((a, b) => a - b);

export function dayPreset(days: readonly number[]): DayPreset {
  const key = sortedDays(days).join();
  return DAY_PRESETS.find((preset) => preset.days.join() === key)?.value ?? 'custom';
}

export function describeDays(days: readonly number[]): string {
  const preset = DAY_PRESETS.find((each) => each.value === dayPreset(days));
  if (preset) return preset.label;
  const runs: number[][] = [];
  for (const day of sortedDays(days)) {
    const run = runs.at(-1);
    if (run && run.at(-1) === day - 1) run.push(day);
    else runs.push([day]);
  }
  if (!runs.length) return 'No days';
  return runs
    .flatMap((run) =>
      run.length >= 3 ? [`${SHORT_DAYS[run[0]!]}–${SHORT_DAYS[run.at(-1)!]}`] : run.map((day) => SHORT_DAYS[day]),
    )
    .join(', ');
}

export function listPhrase(parts: readonly string[]): string {
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

export function countRules(profile: Pick<Profile, 'rules'>): string {
  const counts = new Map<RuleKind, number>();
  for (const rule of profile.rules) counts.set(rule.kind, (counts.get(rule.kind) ?? 0) + 1);
  return listPhrase(
    ORDER.filter((kind) => counts.get(kind)).map((kind) => {
      const count = counts.get(kind)!;
      return `${count} ${NOUNS[kind][count === 1 ? 0 : 1]}`;
    }),
  );
}

export function describeWindow(window: Window, formatTime: (time: string) => string = (time) => time): string {
  const overnight = window.end <= window.start ? ' the next day' : '';
  return `${describeDays(window.days)}, ${formatTime(window.start)} to ${formatTime(window.end)}${overnight}`;
}

/** What the profile shows, in a few words. */
export function describeRules(profile: Pick<Profile, 'mode' | 'rules'>): string {
  const counted = countRules(profile);
  if (profile.mode === 'allow') return counted ? `Only ${counted}` : 'Hides everything';
  return counted ? `Everything except ${counted}` : 'Nothing hidden yet';
}

/** One line for the profile list: what it shows, when it runs, and what else it changes. */
export function summarize(
  profile: Profile,
  formatTime?: (time: string) => string,
  known?: readonly SidebarPage[],
): string {
  const parts = [describeRules(profile)];
  const pages = profile.pages.map((id) => pageLabel(id, known));
  if (pages.length) parts.push(pages.length <= 2 ? `Hides ${listPhrase(pages)}` : `Hides ${pages.length} pages`);
  const [first, ...rest] = profile.schedule;
  if (first) parts.push(describeWindow(first, formatTime) + (rest.length ? ` (+${rest.length} more)` : ''));
  if (profile.status.dnd) parts.push('Pauses notifications');
  else if (profile.status.enabled) parts.push('Sets your status');
  return parts.join(' · ');
}
