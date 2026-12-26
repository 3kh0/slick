export const localTime = (tz: unknown, twelveHour: boolean, now: number): string => {
  if (typeof tz !== 'string' || !tz) return '';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: twelveHour,
    }).format(now);
  } catch {
    return '';
  }
};

export const otherLocalTime = (tz: unknown, viewerTz: unknown, twelveHour: boolean, now: number): string => {
  const text = localTime(tz, twelveHour, now);
  return text && text === localTime(viewerTz, twelveHour, now) ? '' : text;
};

// Slack timestamps are "seconds.microseconds" strings.
export const messageTime = (ts: unknown): number | undefined => {
  if (typeof ts !== 'string' || !/^\d+\.\d+$/.test(ts)) return undefined;
  return Math.floor(Number(ts) * 1000);
};
