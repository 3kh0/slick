const DAY_MS = 86_400_000;
const CAP_SECONDS = 86_000;
const MAX_RESTARTS = 3;

export function endedRoom(value: unknown, id: string, channel: string) {
  if (!id || !value || typeof value !== 'object') return null;
  const room = value as Record<string, unknown>;
  if (room.id !== id || room.has_ended !== true) return null;
  if (room.channels != null && (!Array.isArray(room.channels) || !room.channels.includes(channel))) return null;

  const start = room.date_start;
  // Slack's first sh_room_leave often arrives with date_end still zero.
  const end = room.date_end === 0 ? Math.floor(Date.now() / 1000) : room.date_end;
  const duration =
    typeof start === 'number' && start > 0 && typeof end === 'number' && end >= start ? end - start : null;
  const ts = room.thread_root_ts;
  const threadTs = typeof ts === 'string' && /^[1-9]\d*\.\d+$/.test(ts) ? ts : null;
  return { atLimit: duration == null ? null : duration >= CAP_SECONDS && Number.isFinite(duration), threadTs };
}

export function restartBudget() {
  const recent = new Map<string, number>();
  return (roomId: string) => {
    const now = Date.now();
    for (const [id, at] of recent) if (now - at >= DAY_MS) recent.delete(id);
    if (recent.has(roomId) || recent.size >= MAX_RESTARTS) return false;
    recent.set(roomId, now);
    return true;
  };
}

export function isHuddleEndModal(modal: any): boolean {
  if (modal?.name !== 'huddle_error_modal') return false;
  const element = modal.element?.props;
  const props = element?.children?.props ?? element;
  return (
    !props?.isJoinError && (props?.errorCode === 'ChimeMeetingEnded' || props?.errorCode === 'HuddleEndedForEveryone')
  );
}
