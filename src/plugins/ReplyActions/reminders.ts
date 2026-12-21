import type { Rule } from './rules.ts';

type Prefs = { reminder_notification_time?: string; dnd_enabled?: boolean; dnd_end_hour?: string };
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const delays = { '30m': 30, '1h': 60, '3h': 180 };

function clock(value?: string) {
  const match = value?.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

export function slackTime(prefs: Prefs = {}) {
  // Slack's calculateDueDateTs also respects a later end to the user's quiet hours.
  return (
    clock(prefs.reminder_notification_time) ??
    Math.max(9 * 60, prefs.dnd_enabled ? (clock(prefs.dnd_end_hour) ?? 0) : 0)
  );
}

function onDay(now: Date, days: number, minutes: number) {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
}

function fromText(input: string, now: Date, preferred: number): Date | undefined {
  const text = input.toLowerCase().replace(/https?:\/\/\S+|`[^`]*`/g, ' ');
  const relative = [...text.matchAll(/\bin\s+(an?|\d+)\s*(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/g)];
  const days = [...text.matchAll(/\b(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g)];
  const times = [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b(\d{1,2}):(\d{2})\b/g)];
  if (relative.length) {
    if (relative.length !== 1 || days.length || times.length) return;
    const [, count, unit] = relative[0];
    const amount = count.startsWith('a') ? 1 : Number(count);
    if (!amount) return;
    if (unit.startsWith('d') || unit.startsWith('w')) {
      const date = new Date(now);
      date.setDate(now.getDate() + amount * (unit.startsWith('w') ? 7 : 1));
      return date;
    }
    return new Date(+now + amount * (unit.startsWith('h') ? 60 : 1) * 60000);
  }
  if (days.length > 1 || times.length > 1 || (!times.length && !days.length)) return;
  const day = days[0]?.[1];
  let minutes = preferred;
  if (times.length) {
    const [, hour, minute, period, h24, m24] = times[0];
    const h = Number(hour ?? h24),
      m = Number(minute ?? m24 ?? 0);
    if (m > 59 || (period ? h < 1 || h > 12 : h > 23)) return;
    minutes = (period ? (h % 12) + (period === 'pm' ? 12 : 0) : h) * 60 + m;
  } else if (/\bat\s+\d|\b(?:morning|noon|afternoon|evening|midnight)\b/.test(text)) return;
  const weekday = weekdays.indexOf(day);
  const offset = weekday >= 0 ? (weekday - now.getDay() + 7) % 7 : day === 'tomorrow' ? 1 : 0;
  const due = onDay(now, offset, minutes);
  if (due <= now && weekday >= 0) return onDay(now, 7, minutes);
  return due;
}

export function reminderTime(choice: Rule['reminder'], text: string, prefs: Prefs, now = new Date()) {
  const preferred = slackTime(prefs);
  let due: Date | undefined;
  switch (choice) {
    case 'custom':
    case 'off':
      return;
    case 'text':
      due = fromText(text, now, preferred);
      break;
    case 'tomorrow':
      due = onDay(now, 1, preferred);
      break;
    case 'monday':
      due = onDay(now, (8 - now.getDay()) % 7 || 7, preferred);
      break;
    default:
      due = new Date(+now + delays[choice] * 60000);
  }
  if (due && due > now) return Math.floor(+due / 1000);
}
