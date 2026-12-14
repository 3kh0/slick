// Finish Slack's short slide and fade animations as soon as they start. Decide
// on computed timing and keyframes: declared longhands miss shorthands, var()
// and later rules, and toasts, highlights and loaders also use finite animations.

const MAX_MS = 400;
// Like the transition override: long enough that `animationend` still fires.
const SHORT_MS = 0.01;
const MOTION = new Set(['opacity', 'transform', 'translate', 'scale']);
const META = new Set(['offset', 'computedOffset', 'easing', 'composite']);

type Effect = {
  getComputedTiming(): { iterations?: number | null; duration?: number | string | CSSNumericValue };
  getKeyframes(): Record<string, unknown>[];
  updateTiming(timing: { duration: number; delay?: number }): void;
  target?: Element | null;
  pseudoElement?: string | null;
};

/** One plain fade or slide from one state to another, with nothing that counts time. */
export function isEntranceOrExit(effect: Effect): boolean {
  const { iterations, duration } = effect.getComputedTiming();
  if (iterations !== 1 || typeof duration !== 'number' || duration <= SHORT_MS || duration > MAX_MS) return false;
  const frames = effect.getKeyframes();
  if (frames.length !== 2 || frames[0].computedOffset !== 0 || frames[1].computedOffset !== 1) return false;
  if (frames.some((frame) => String(frame.easing ?? '').includes('steps'))) return false;
  let changed = false;
  for (const property of new Set([...Object.keys(frames[0]), ...Object.keys(frames[1])])) {
    if (META.has(property)) continue;
    if (!MOTION.has(property)) return false;
    if (frames[0][property] !== frames[1][property]) changed = true;
  }
  return changed;
}

function shorten(animation: Animation, effect: Effect, all: boolean): void {
  if (!all) {
    if (isEntranceOrExit(effect)) effect.updateTiming({ duration: SHORT_MS });
    return;
  }
  const { iterations, duration } = effect.getComputedTiming();
  // Scroll-driven animations have no duration to cut.
  if (typeof duration !== 'number') return;
  if (iterations === Infinity) animation.cancel();
  else if (duration > SHORT_MS) effect.updateTiming({ duration: SHORT_MS, delay: 0 });
}

// With `all`, looping animations are cancelled (they never finish), leaving the element's own style.
export function shortenAnimations(root: Document, { all = false } = {}): { stop(): void } {
  const seen = new WeakSet<Animation>();
  const onStart = (event: AnimationEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const pseudo = event.pseudoElement || null;
    for (const animation of target.getAnimations(pseudo ? { subtree: true } : undefined)) {
      if ((animation as CSSAnimation).animationName !== event.animationName || seen.has(animation)) continue;
      const effect = animation.effect as unknown as Effect | null;
      if (!effect || effect.target !== target || (effect.pseudoElement ?? null) !== pseudo) continue;
      seen.add(animation);
      shorten(animation, effect, all);
    }
  };
  // Transitions declared in stylesheets are already cut; this catches inline and script-set ones.
  const onTransition = (event: TransitionEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const pseudo = event.pseudoElement || null;
    for (const animation of target.getAnimations(pseudo ? { subtree: true } : undefined)) {
      if ((animation as CSSTransition).transitionProperty !== event.propertyName) continue;
      const effect = animation.effect as unknown as Effect | null;
      if (!effect || effect.target !== target || (effect.pseudoElement ?? null) !== pseudo) continue;
      animation.finish();
    }
  };
  root.addEventListener('animationstart', onStart, true);
  if (all) root.addEventListener('transitionrun', onTransition, true);
  return {
    stop: () => {
      root.removeEventListener('animationstart', onStart, true);
      root.removeEventListener('transitionrun', onTransition, true);
    },
  };
}
