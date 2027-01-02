const SPEAK_MS = 300;
const QUIET_MS = 1000;

/**
 * Who's talking, without the flicker: you join after talking for a moment and leave after a proper pause.
 * Call it when `active` changes, and again after `next` ms.
 */
export function steadySpeakers() {
  const heard = new Map<string, { since: number; quietAt: number; shown: boolean }>();
  return (active: readonly string[], now: number): { speakers: string[]; next: number } => {
    let next = Infinity;
    for (const id of active) {
      const speaker = heard.get(id);
      if (speaker && now < speaker.quietAt + QUIET_MS) speaker.quietAt = Infinity;
      else {
        heard.delete(id);
        heard.set(id, { since: now, quietAt: Infinity, shown: false });
      }
    }
    for (const [id, speaker] of heard) {
      let wait: number;
      if (active.includes(id)) {
        wait = speaker.since + SPEAK_MS - now;
        if (wait <= 0) speaker.shown = true;
      } else {
        speaker.quietAt = Math.min(speaker.quietAt, now);
        wait = speaker.quietAt + QUIET_MS - now;
        if (wait <= 0) heard.delete(id);
      }
      if (wait > 0) next = Math.min(next, wait);
    }
    return { speakers: [...heard].filter(([, { shown }]) => shown).map(([id]) => id), next };
  };
}
