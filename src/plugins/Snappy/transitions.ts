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
const FIRST_SCAN_MS = 3_000;
const SETTLE_MS = 1_000;
const WORKSPACE = '.p-client_workspace, .p-workspace__primary_view';
const SLICE_MS = 4;

/** Style rules between yields; a yield per rule cost more than the scan itself. */
const BATCH = 64;

function hasDuration(style: CSSStyleDeclaration): boolean {
  const duration = style.transitionDuration;
  if (duration) return duration.includes('var(') || duration.split(',').some((part) => Number.parseFloat(part) > 0);
  // A shorthand built from var() leaves its longhands empty until computed.
  return style.transition.includes('var(');
}

export type TransitionOverride = { stop(): void };

/** `visit` returns the selector to override, or undefined when the rule doesn't concern the rewriter. */
export type RuleRewriter = {
  visit(rule: CSSStyleRule, selector?: string): string | undefined;
  flush(): void;
  discard?(): void;
  fingerprint?: string;
};

/** Pre-order index paths of the rules a full scan of one sheet acted on. */
export type SheetEntry = { count: number; paths: number[][] };
export type ScanCache = { get(href: string): SheetEntry | undefined; set(href: string, entry: SheetEntry): void };

/** Changes whenever the scan or rewriter code does, so a cache never outlives the logic that filled it. */
export function scanFingerprint(rewriter?: RuleRewriter): string {
  const text = [String(hasDuration), String(overrideTransitions), rewriter?.fingerprint ?? ''].join('\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

function resolve(rules: CSSRuleList, paths: number[][]): CSSStyleRule[] | undefined {
  const out: CSSStyleRule[] = [];
  for (const path of paths) {
    let rule: CSSRule | undefined;
    let list: CSSRuleList | undefined = rules;
    for (const index of path) {
      rule = list?.[index];
      list = (rule as CSSGroupingRule | undefined)?.cssRules;
    }
    if (!(rule instanceof CSSStyleRule)) return undefined;
    out.push(rule);
  }
  return out;
}

// Each batch gets its own key, so later batches add a sheet instead of
// re-parsing earlier ones.
export function overrideTransitions(
  emit: (css: string, key: string) => void,
  rewriter?: RuleRewriter,
  cache?: ScanCache,
): TransitionOverride {
  const known = new Set<string>();
  /** Rule count per sheet at its last scan; a change means Slack inserted rules. */
  const scanned = new WeakMap<CSSStyleSheet, number>();
  let batch = 0;
  let scans = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;
  let work: Generator<void> | undefined;
  let stopped = false;

  const scan = function* (): Generator<void> {
    const found = new Set<string>();
    const visited = new Map<CSSStyleSheet, number>();
    const learned = new Map<string, SheetEntry>();
    let steps = 0;
    const visit = (rule: CSSStyleRule) => {
      const rewritten = rewriter?.visit(rule, rule.selectorText);
      const duration = hasDuration(rule.style);
      if (duration) found.add(rewritten ?? rule.selectorText);
      return duration || rewritten !== undefined;
    };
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
      // Same href and rule count is the same hashed file; replay only the rules a full walk acted on.
      const href = cache && !scanned.has(sheet) ? sheet.href : null;
      const entry = href ? cache?.get(href) : undefined;
      const replay = entry?.count === count ? resolve(rules, entry.paths) : undefined;
      if (href && entry && replay) {
        for (const rule of replay) {
          visit(rule);
          if (++steps % BATCH === 0) yield;
        }
        learned.set(href, entry);
        visited.set(sheet, count);
        continue;
      }
      const paths: number[][] | undefined = href ? [] : undefined;
      // Pre-order walk; @media, @supports, @layer and nested rules all carry cssRules.
      const lists: CSSRuleList[] = [rules];
      const next: number[] = [0];
      while (lists.length) {
        const top = lists.length - 1;
        const list = lists[top];
        const index = next[top]++;
        if (index >= list.length) {
          lists.pop();
          next.pop();
          continue;
        }
        const rule = list[index];
        if (rule instanceof CSSStyleRule) {
          if (visit(rule)) paths?.push(next.map((i) => i - 1));
          if (++steps % BATCH === 0) yield;
        }
        const nested = (rule as CSSGroupingRule).cssRules;
        if (nested) {
          lists.push(nested);
          next.push(0);
        }
      }
      if (href && paths && rules.length === count) learned.set(href, { count, paths });
      visited.set(sheet, count);
    }
    rewriter?.flush();
    // An interrupted scan emits nothing. Only cache completed scans so sheets
    // visited before an interruption still get their transition overrides.
    for (const [sheet, count] of visited) scanned.set(sheet, count);
    for (const [href, entry] of learned) cache?.set(href, entry);

    const fresh = [...found].filter((selector) => !known.has(selector));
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
    // Fast while Slack loads its stylesheets, then rarely; idle time only.
    const delay = ++scans < 10 ? 1_000 : RESCAN_MS;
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
    },
  };
}
