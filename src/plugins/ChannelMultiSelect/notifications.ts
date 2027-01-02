type PlatformLevel = 'everything' | 'mentions_dms';
export type NotificationAction =
  | { type: 'notify'; level: PlatformLevel; separateMobile: Set<string> }
  | { type: 'notify'; level: 'mute' | 'unmute' }
  | { type: 'notify'; level: 'temporary'; until: number };

type Override = { desktop?: string; mobile?: string; muted?: boolean; temp_mute_expiration_ts?: number | string };
type Preferences = {
  all_notifications_prefs?: {
    channels?: Record<string, Override>;
    global?: { global_desktop?: string; global_mobile?: string };
  };
  dnd_days?: string;
  dnd_end_hour?: string;
  [key: string]: unknown;
};

export function tomorrow(prefs: Preferences, now: Date) {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][next.getDay()];
  const custom = prefs.dnd_days === 'custom' && prefs['dnd_enabled_' + day] === 'partial';
  const end = custom ? prefs['dnd_before_' + day] : prefs.dnd_end_hour;
  const time = typeof end === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(end) ? end : '09:00';
  const [hour, minute] = time.split(':').map(Number);
  next.setHours(hour, minute, 0, 0);
  return Math.floor(next.getTime() / 1000);
}

function normalized(level?: string) {
  return level === 'nothing' ? 'mentions_dms' : level;
}

export function notificationSettings(
  state: { userPrefs?: Preferences; mutedChannels?: Record<string, { isMuted?: boolean }> },
  ids: Set<string>,
  now = new Date(),
) {
  const prefs = state.userPrefs ?? {};
  const { global, channels } = prefs.all_notifications_prefs ?? {};
  const separateMobile = new Set<string>();
  const levels = new Set<string | undefined>();
  const durations = new Set<string | undefined>();
  const next = tomorrow(prefs, now);
  for (const id of ids) {
    const channel = channels?.[id];
    const desktop = normalized(channel?.desktop || global?.global_desktop);
    const mobile = normalized(channel?.mobile || global?.global_mobile);
    if (!desktop || (mobile && desktop !== mobile)) separateMobile.add(id);
    const until = Number(channel?.temp_mute_expiration_ts);
    const temporary = until > now.getTime() / 1000;
    const muted = state.mutedChannels?.[id]?.isMuted || channel?.muted || temporary;
    levels.add(muted ? 'mute' : desktop);
    durations.add(temporary ? (Math.abs(until - next) < 300 ? 'tomorrow' : 'hour') : undefined);
  }
  return {
    current: levels.size === 1 ? [...levels][0] : undefined,
    duration: durations.size === 1 ? [...durations][0] : undefined,
    separateMobile,
  };
}
