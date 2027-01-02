const STALLED_REPORTS = 5;

/** Notices when no microphone audio leaves for a few seconds. Being muted still sends silence, so that doesn't count. */
export function createSendingWatch(onChange: (stalled: boolean) => void) {
  let empty = 0;
  let stalled = false;
  const report = (next: boolean) => {
    if (next === stalled) return;
    stalled = next;
    onChange(next);
  };
  return {
    /** Packets sent in the last second, about once a second. */
    sent(packets: number, interrupted: boolean) {
      if (!Number.isFinite(packets)) return;
      empty = packets > 0 || interrupted ? 0 : empty + 1;
      if (packets > 0) report(false);
      else if (empty >= STALLED_REPORTS) report(true);
    },
  };
}

/** What sort of audio device this is, without its name, which often has someone's own in it. */
export function audioDeviceKind(label: string): string {
  if (/airpods|beats|buds|bluetooth|hands-?free/i.test(label)) return 'Bluetooth';
  if (/built-?in|macbook|internal|realtek/i.test(label)) return 'built-in';
  return label ? 'other' : 'unknown';
}
