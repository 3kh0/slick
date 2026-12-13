// Collapse Slack's transitions without touching elements that have none.
//
// Never use a universal `* { transition-duration }` rule: any transition
// longhand gives every element `transition-property: all`, so Chromium diffs
// every property on every recalc (measured 2-4x slower style recalc). Override
// only selectors that already declare a transition. `.01ms`, not `0s`/`none`:
// Slack's JS waits on `transitionend`, which a zero transition never fires.

const OVERRIDE = 'transition-duration: .01ms !important; transition-delay: 0s !important;';
/** Selectors per emitted rule. One unparseable selector voids its whole list. */
const CHUNK = 200;
const RESCAN_MS = 5_000;
const FIRST_SCAN_MS = 2_500;
const SETTLE_MS = 1_000;
const WORKSPACE = '.p-client_workspace, .p-workspace__primary_view';
const SLICE_MS = 4;

function hasDuration(style: CSSStyleDeclaration): boolean {
  const duration = style.transitionDuration ?? style.getPropertyValue('transition-duration');
  if (duration) return duration.includes('var(') || duration.split(',').some((part) => Number.parseFloat(part) > 0);
  // A shorthand built from var() leaves its longhands empty until computed.
  const shorthand = style.transition ?? style.getPropertyValue('transition');
  return Boolean(shorthand && shorthand.includes('var('));
}

function hasFiniteAnimation(style: CSSStyleDeclaration): boolean {
  const duration = style.animationDuration ?? style.getPropertyValue('animation-duration');
  const shorthand = duration ? '' : (style.animation ?? style.getPropertyValue('animation'));
  if (!duration && !shorthand) return false;
  const iter = style.animationIterationCount ?? style.getPropertyValue('animation-iteration-count');
  if (iter && iter.includes('infinite')) return false;
  if (shorthand && shorthand.includes('infinite')) return false;
  if (duration) return duration.includes('var(') || duration.split(',').some((part) => Number.parseFloat(part) > 0);
  return shorthand.includes('var(');
}

export type TransitionOverride = { stop(): void };

export type RuleRewriter = { visit(rule: CSSStyleRule): string; flush(): void; discard?(): void };

type SavedTiming = {
  tShort?: string;
  tShortP?: string;
  tDur?: string;
  tDurP?: string;
  tDel?: string;
  tDelP?: string;
  aShort?: string;
  aShortP?: string;
  aDur?: string;
  aDurP?: string;
  aDel?: string;
  aDelP?: string;
  hasT: boolean;
  hasA: boolean;
};

// Collapse transitions and finite animations in place on writable CSSStyleRules
// during the same batched CSSOM flush as selector rewrites, avoiding emitting a
// 20+ KB extra <style> sheet full of duplicated complex selectors. Falls back
// to `emit` only if a rule rejects in-place mutation.
export function overrideTransitions(
  emit: (css: string, key: string) => void,
  rewriter?: RuleRewriter,
): TransitionOverride {
  const known = new Set<string>();
  const mutated = new Map<CSSStyleRule, SavedTiming>();
  /** Rule count per sheet at its last scan; a change means Slack inserted rules. */
  const scanned = new WeakMap<CSSStyleSheet, number>();
  let batch = 0;
  let scans = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;
  let work: Generator<void> | undefined;
  let stopped = false;

  const scan = function* (): Generator<void> {
    const fallback = new Set<string>();
    const pendingMutate: { rule: CSSStyleRule; hasT: boolean; hasA: boolean }[] = [];
    const visited = new Map<CSSStyleSheet, number>();
    for (const sheet of document.styleSheets) {
      const owner = sheet.ownerNode as HTMLElement | null;
      if (owner?.dataset?.slickStyle !== undefined) continue;
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue; // cross-origin without CORS
      }
      if (scanned.get(sheet) === rules.length) continue;
      const count = rules.length;
      let step = 0;
      const stack: CSSRuleList[] = [rules];
      while (stack.length) {
        const list = stack.pop()!;
        for (let i = 0; i < list.length; i++) {
          const rule = list[i];
          if (rule instanceof CSSStyleRule) {
            const selector = rewriter?.visit(rule);
            const style = rule.style;
            if (!mutated.has(rule) && style && style.length > 0) {
              const hasT = hasDuration(style);
              const hasA = hasFiniteAnimation(style);
              if (hasT || hasA) {
                if (typeof style.setProperty === 'function') pendingMutate.push({ rule, hasT, hasA });
                else if (hasT) fallback.add(selector ?? rule.selectorText);
              }
            }
            if ((++step & 255) === 0) yield;
          }
          const nested = (rule as CSSGroupingRule).cssRules;
          if (nested?.length) stack.push(nested);
        }
      }
      visited.set(sheet, count);
    }
    rewriter?.flush();
    for (let i = 0; i < pendingMutate.length; i++) {
      const { rule, hasT, hasA } = pendingMutate[i];
      if (mutated.has(rule)) continue;
      const style = rule.style;
      const saved: SavedTiming = { hasT, hasA };
      try {
        if (hasT) {
          saved.tShort = style.getPropertyValue('transition');
          saved.tShortP = style.getPropertyPriority('transition');
          saved.tDur = style.getPropertyValue('transition-duration');
          saved.tDurP = style.getPropertyPriority('transition-duration');
          saved.tDel = style.getPropertyValue('transition-delay');
          saved.tDelP = style.getPropertyPriority('transition-delay');
          style.setProperty('transition-duration', '.01ms', 'important');
          style.setProperty('transition-delay', '0s', 'important');
        }
        if (hasA) {
          saved.aShort = style.getPropertyValue('animation');
          saved.aShortP = style.getPropertyPriority('animation');
          saved.aDur = style.getPropertyValue('animation-duration');
          saved.aDurP = style.getPropertyPriority('animation-duration');
          saved.aDel = style.getPropertyValue('animation-delay');
          saved.aDelP = style.getPropertyPriority('animation-delay');
          style.setProperty('animation-duration', '.01ms', 'important');
          style.setProperty('animation-delay', '0s', 'important');
        }
        mutated.set(rule, saved);
      } catch {
        if (hasT) fallback.add(rule.selectorText);
      }
    }
    // An interrupted scan emits nothing. Only cache completed scans so sheets
    // visited before an interruption still get their transition overrides.
    for (const [sheet, count] of visited) scanned.set(sheet, count);

    const fresh = [...fallback].filter((selector) => !known.has(selector));
    if (!fresh.length) return;
    for (const selector of fresh) known.add(selector);

    const css: string[] = [];
    for (let i = 0; i < fresh.length; i += CHUNK) css.push(`${fresh.slice(i, i + CHUNK).join(',\n')} { ${OVERRIDE} }`);
    emit(css.join('\n'), `transitions:${batch++}`);
  };

  const scheduleIdle = () => {
    timer = undefined;
    if (stopped || document.hidden) return;
    idle = requestIdleCallback(loop, { timeout: SETTLE_MS });
  };
  const loop = (deadline: IdleDeadline) => {
    idle = undefined;
    if (stopped || document.hidden) return;
    work ??= scan();
    let done = false;
    const start = performance.now();
    try {
      // A timeout can fire while Slack is busy. Still cap our own work instead
      // of turning one idle callback into a scan of 80,000+ rules.
      do {
        done = work.next().done === true;
      } while (!done && performance.now() - start < SLICE_MS && deadline.timeRemaining() > 1);
    } catch (error) {
      console.error('[slick] [Snappy] transition scan failed:', error);
      done = true;
    }
    if (!done) {
      scheduleIdle();
      return;
    }
    work = undefined;
    // Fast while Slack loads its initial stylesheets, then rarely; idle time only.
    const delay = ++scans < 3 ? 2_000 : RESCAN_MS;
    timer = setTimeout(scheduleIdle, delay);
  };
  // Rewriting selectors rebuilds Slack's rule index; keep that out of first paint.
  const waitForWorkspace = () => {
    timer = undefined;
    if (stopped || document.hidden) return;
    if (!document.querySelector(WORKSPACE)) {
      timer = setTimeout(waitForWorkspace, 250);
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      if (stopped || document.hidden) return;
      idle = requestIdleCallback(loop, { timeout: FIRST_SCAN_MS });
    }, SETTLE_MS);
  };
  const cancelPending = () => {
    clearTimeout(timer);
    timer = undefined;
    if (idle !== undefined) cancelIdleCallback(idle);
    idle = undefined;
  };
  const onVisibilityChange = () => {
    cancelPending();
    if (stopped) return;
    if (document.hidden) {
      // CSSRuleList is live: resuming its old iterator after hidden mutations
      // can skip rules. Restart without applying an unfinished rewrite batch.
      work = undefined;
      rewriter?.discard?.();
      return;
    }
    // Let the returning workspace settle before restarting idle work.
    if (scans) timer = setTimeout(scheduleIdle, scans < 10 ? SETTLE_MS : RESCAN_MS);
    else waitForWorkspace();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  waitForWorkspace();

  return {
    stop() {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cancelPending();
      work = undefined;
      rewriter?.discard?.();
      for (const [rule, saved] of mutated) {
        try {
          if (saved.hasT) {
            if (saved.tShort && saved.tShort.includes('var(')) {
              rule.style.removeProperty('transition-duration');
              rule.style.removeProperty('transition-delay');
              rule.style.setProperty('transition', saved.tShort, saved.tShortP);
            } else {
              if (saved.tDur) rule.style.setProperty('transition-duration', saved.tDur, saved.tDurP);
              else rule.style.removeProperty('transition-duration');
              if (saved.tDel) rule.style.setProperty('transition-delay', saved.tDel, saved.tDelP);
              else rule.style.removeProperty('transition-delay');
            }
          }
          if (saved.hasA) {
            if (saved.aShort && saved.aShort.includes('var(')) {
              rule.style.removeProperty('animation-duration');
              rule.style.removeProperty('animation-delay');
              rule.style.setProperty('animation', saved.aShort, saved.aShortP);
            } else {
              if (saved.aDur) rule.style.setProperty('animation-duration', saved.aDur, saved.aDurP);
              else rule.style.removeProperty('animation-duration');
              if (saved.aDel) rule.style.setProperty('animation-delay', saved.aDel, saved.aDelP);
              else rule.style.removeProperty('animation-delay');
            }
          }
        } catch {}
      }
      mutated.clear();
    },
  };
}
