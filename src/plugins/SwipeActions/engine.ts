export type Side = 1 | -1;
export type Sides = Record<Side, boolean>;

export type Tuning = {
  thresholdPx: number;
  hysteresisPx: number;
  pullBackPx: number;
  maxTravelPx: number;
  resistance: number;
  axisLockPx: number;
  axisRatio: number;
  direction: 'natural' | 'reversed';
  commit: 'release' | 'threshold';
  idleMs: number;
  holdMs: number;
  holdMinDelta: number;
  decayEvents: number;
  decayMinDelta: number;
  decayRatio: number;
  flingVelocity: number;
  haptic: boolean;
  newTouchGapMs: number;
  newTouchDrop: number;
};

export const DEFAULT_TUNING: Tuning = {
  thresholdPx: 90,
  hysteresisPx: 12,
  pullBackPx: 20,
  maxTravelPx: 200,
  resistance: 0.5,
  axisLockPx: 6,
  axisRatio: 1.5,
  direction: 'natural',
  commit: 'release',
  idleMs: 120,
  holdMs: 300,
  holdMinDelta: 3,
  decayEvents: 4,
  decayMinDelta: 12,
  decayRatio: 0.85,
  flingVelocity: 5,
  haptic: true,
  newTouchGapMs: 25,
  newTouchDrop: 0.6,
};

export type MoveState = { offset: number; side: Side; progress: number; armed: Side | 0 };
export type CommitHow = 'threshold' | 'release' | 'fling';

export type EngineOptions = {
  tuning: () => Tuning;
  findRow(target: EventTarget | null): HTMLElement | null;
  sides(row: HTMLElement): Sides;
  haptic(): void;
  onStart(row: HTMLElement): void;
  onMove(row: HTMLElement, state: MoveState): void;
  onCommit(row: HTMLElement, side: Side, how: CommitHow): void;
  onEnd(row: HTMLElement, committed: boolean): void;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

type Stage = 'idle' | 'deciding' | 'tracking' | 'passthrough' | 'coasting';
type Sample = { t: number; fx: number; abs: number };

const NOTCH_PX = 50;
const NO_SIDES: Sides = { 1: false, [-1]: false };

export function isCoarseWheel(event: WheelEvent): boolean {
  if (event.deltaMode !== 0 || event.shiftKey) return true;
  return Math.max(Math.abs(event.deltaX), Math.abs(event.deltaY)) >= NOTCH_PX;
}

export function shapeTravel(raw: number, tuning: Tuning): number {
  const thr = tuning.thresholdPx;
  const max = Math.max(tuning.maxTravelPx, thr + 1);
  const a = Math.abs(raw);
  let d = a <= thr ? a : thr + (a - thr) * (1 - tuning.resistance);
  if (d > max) {
    const over = d - max;
    d = max + (40 * over) / (40 + over);
  }
  return Math.sign(raw) * d;
}

export function isDecaying(hist: Sample[], tuning: Tuning): boolean {
  const n = tuning.decayEvents;
  if (hist.length < n + 1) return false;
  const run = hist.slice(-(n + 1));
  if (run[0].abs < tuning.decayMinDelta) return false;
  for (let i = 1; i < run.length; i++) {
    if (run[i].abs > run[i - 1].abs || Math.sign(run[i].fx) !== Math.sign(run[0].fx)) return false;
  }
  return run[n].abs <= run[0].abs * tuning.decayRatio;
}

export function createSwipeEngine(opts: EngineOptions) {
  const now = opts.now ?? (() => performance.now());
  const setTimer = opts.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms));
  const clearTimer = opts.clearTimer ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let stage: Stage = 'idle';
  let row: HTMLElement | null = null;
  let sides: Sides = NO_SIDES;
  let raw = 0;
  let offset = 0;
  let armed: Side | 0 = 0;
  let peak = 0;
  let accX = 0;
  let accY = 0;
  let lastT = -Infinity;
  let lastMag = 0;
  let lastDx = 0;
  let hist: Sample[] = [];
  let samples: { t: number; raw: number }[] = [];
  let timer: unknown;

  const allowed = (value: number) => (value > 0 ? sides[1] : value < 0 ? sides[-1] : true);

  function onWheel(event: WheelEvent) {
    const tuning = opts.tuning();
    // The event's own time: events queued behind a slow render keep their real spacing.
    const t = event.timeStamp > 0 ? event.timeStamp : now();
    const gap = t - lastT;
    const ax = Math.abs(event.deltaX);
    const ay = Math.abs(event.deltaY);
    const held = stage === 'tracking' && lastMag >= tuning.holdMinDelta && gap <= tuning.holdMs && ax >= ay;
    const fresh = gap > tuning.idleMs && !held;
    const mag = Math.max(ax, ay);
    const newTouch =
      !fresh &&
      (((stage === 'coasting' || stage === 'passthrough') &&
        tuning.newTouchDrop > 0 &&
        gap >= tuning.newTouchGapMs &&
        lastMag >= 4 &&
        mag <= lastMag * tuning.newTouchDrop) ||
        (stage === 'coasting' &&
          ((ay >= 4 && ay > 2 * ax) || (ax >= 2 && lastDx !== 0 && Math.sign(event.deltaX) !== Math.sign(lastDx)))));
    const prevStage = stage;

    if (fresh) {
      if (stage === 'tracking') release(t, tuning);
      if (stage !== 'idle') stage = 'idle';
    } else if (newTouch) {
      stage = 'idle';
    }
    lastT = t;
    lastMag = mag;
    if (event.deltaX) lastDx = event.deltaX;
    schedule(tuning);

    let consumed = false;
    if (stage === 'coasting') {
      consumed = true;
    } else if (stage === 'idle') {
      const found = opts.findRow(event.target);
      if (!found || isCoarseWheel(event)) {
        stage = 'passthrough';
      } else {
        sides = opts.sides(found);
        if (!sides[1] && !sides[-1]) stage = 'passthrough';
        else {
          row = found;
          accX = 0;
          accY = 0;
          stage = 'deciding';
        }
      }
    }

    const fx = tuning.direction === 'reversed' ? event.deltaX : -event.deltaX;
    if (stage === 'deciding' && row) {
      accX += fx;
      accY += event.deltaY;
      if (Math.hypot(accX, accY) < tuning.axisLockPx) {
        // Chromium only lets the rest of a stream be cancelled if its first event was.
        consumed = Math.abs(accX) >= Math.abs(accY);
      } else if (Math.abs(accX) > tuning.axisRatio * Math.abs(accY)) {
        stage = 'tracking';
        raw = 0;
        offset = 0;
        armed = 0;
        peak = 0;
        samples = [];
        hist = [{ t, fx, abs: Math.abs(fx) }];
        opts.onStart(row);
        move(accX, t, tuning);
        consumed = true;
      } else {
        stage = 'passthrough';
      }
    } else if (stage === 'tracking' && prevStage === 'tracking') {
      move(fx, t, tuning);
      consumed = true;
      hist.push({ t, fx, abs: Math.abs(fx) });
      if (hist.length > tuning.decayEvents + 2) hist.shift();
      if (stage === 'tracking' && isDecaying(hist, tuning)) lift(t, tuning);
    } else if (stage === 'tracking') {
      consumed = true;
    }

    if (consumed && event.cancelable) event.preventDefault();
  }

  function setArmed(next: Side | 0, tuning: Tuning, quiet = false) {
    if (next === armed) return;
    armed = next;
    if (next !== 0 && !quiet && tuning.haptic) {
      try {
        opts.haptic();
      } catch {}
    }
  }

  function update(tuning: Tuning) {
    if (!row) return;
    const a = Math.abs(offset);
    const side: Side = offset >= 0 ? 1 : -1;
    opts.onMove(row, { offset, side, progress: a / tuning.thresholdPx, armed });
  }

  function move(delta: number, t: number, tuning: Tuning) {
    raw += delta;
    if (!allowed(raw)) raw = 0;
    offset = shapeTravel(raw, tuning);
    samples.push({ t, raw });
    while (samples.length > 2 && t - samples[0].t > 80) samples.shift();

    const a = Math.abs(offset);
    const side: Side = offset >= 0 ? 1 : -1;
    const thr = tuning.thresholdPx;
    peak = Math.sign(offset) === Math.sign(peak) ? Math.max(Math.abs(peak), a) * side : offset;
    const pulledBack = Math.abs(peak) - a;
    if (armed === 0 && a >= thr && offset !== 0 && pulledBack <= tuning.pullBackPx - tuning.hysteresisPx)
      setArmed(side, tuning);
    else if (armed !== 0 && (armed !== side || a < thr - tuning.hysteresisPx || pulledBack > tuning.pullBackPx))
      setArmed(0, tuning);
    update(tuning);
    if (armed !== 0 && tuning.commit === 'threshold') commit(armed, 'threshold');
  }

  function lift(t: number, tuning: Tuning) {
    const n = tuning.decayEvents;
    const run = hist.slice(-(n + 1));
    if (Math.sign(run[0].fx) !== Math.sign(raw)) return release(t, tuning, undefined, true);
    const before = hist[hist.length - n - 2];
    const dt = Math.max(4, run[0].t - (before ? before.t : run[0].t - 8.3));
    const speed = run[0].fx / dt;
    let at = raw;
    for (let i = 1; i < run.length; i++) at -= run[i].fx;
    if (!allowed(at)) at = 0;
    raw = at;
    offset = shapeTravel(at, tuning);
    const a = Math.abs(offset);
    const side: Side = offset >= 0 ? 1 : -1;
    const thr = tuning.thresholdPx;
    const keep = offset !== 0 && (a >= thr || (armed === side && a >= thr - tuning.hysteresisPx));
    setArmed(keep ? side : 0, tuning, true);
    update(tuning);
    release(t, tuning, speed);
  }

  function velocity(): number {
    if (samples.length < 2) return 0;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dt = last.t - first.t;
    return dt > 0 ? (last.raw - first.raw) / dt : 0;
  }

  function commit(side: Side, how: CommitHow = 'release') {
    const committed = row;
    try {
      if (committed) opts.onCommit(committed, side, how);
    } finally {
      settle(true);
    }
  }

  function release(_t: number, tuning: Tuning, liftVelocity?: number, cancelled = false) {
    if (stage !== 'tracking') return;
    if (!cancelled && armed !== 0) return commit(armed);
    const v = liftVelocity ?? velocity();
    const fling = tuning.flingVelocity;
    const side: Side = v > 0 ? 1 : -1;
    if (!cancelled && fling > 0 && Math.abs(v) >= fling && sides[side] && Math.sign(v) === Math.sign(offset)) {
      return commit(side, 'fling');
    }
    settle(false);
  }

  function settle(committed: boolean) {
    const ended = row;
    stage = 'coasting';
    raw = 0;
    offset = 0;
    armed = 0;
    peak = 0;
    samples = [];
    hist = [];
    row = null;
    if (ended) opts.onEnd(ended, committed);
  }

  // A finger resting mid-swipe sends nothing, so a stop that isn't momentum dying out waits longer.
  const waitLeft = (tuning: Tuning) =>
    (stage === 'tracking' && lastMag >= tuning.holdMinDelta ? tuning.holdMs : tuning.idleMs) - (now() - lastT);

  function schedule(tuning: Tuning) {
    clearTimer(timer);
    timer = setTimer(tick, Math.max(0, waitLeft(tuning)) + 10);
  }

  function tick() {
    const tuning = opts.tuning();
    if (waitLeft(tuning) >= 0) return schedule(tuning);
    if (stage === 'tracking') release(now(), tuning);
    stage = 'idle';
  }

  return {
    onWheel,
    cancel() {
      if (stage === 'tracking') release(now(), opts.tuning(), undefined, true);
    },
    dispose() {
      this.cancel();
      clearTimer(timer);
    },
  };
}
