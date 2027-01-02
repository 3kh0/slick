type Run = () => void;

/** The parts of Chime's DefaultReconnectController this touches; most are private in its types. */
export interface ReconnectController {
  shouldReconnect: boolean;
  backoffTimer: { stop(): void } | null;
  backoffCancel: Run | null;
  hasPastReconnectDeadline(): boolean;
  retryWithBackoff(retry: Run, cancel: Run): boolean;
}

/**
 * Chime asks to reconnect once for each thing it notices is wrong, and a second
 * try tears down the connection the first one just made. Joins them into one,
 * and returns a function that runs the waiting tries now.
 */
export function singleRetry(prototype: ReconnectController): Run {
  const waiting = new Map<ReconnectController, Run>();
  const schedule = prototype.retryWithBackoff;
  prototype.retryWithBackoff = function (retry, cancel) {
    if (waiting.has(this) && this.shouldReconnect && !this.hasPastReconnectDeadline()) return true;
    const start = () => {
      waiting.delete(this);
      retry();
    };
    const willRetry = schedule.call(this, start, () => {
      waiting.delete(this);
      cancel();
    });
    if (willRetry) waiting.set(this, start);
    return willRetry;
  };
  return () => {
    for (const [controller, start] of waiting) {
      controller.backoffTimer?.stop();
      controller.backoffCancel = null;
      start();
    }
  };
}
