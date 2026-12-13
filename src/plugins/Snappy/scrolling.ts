// Slack stops hover during scrolls with `pointer-events: none` on the virtual
// list. That property inherits, so every scroll start and stop restyles every
// rendered message. A covering pseudo-element blocks the same hits instead.

import type { RuleRewriter } from './transitions.ts';

const SCROLLING = '.c-virtual_list__scroll_container--scrolling';

// Sticky day dividers sit at z-index 199 and keep their date pill clickable, as Slack's rule does.
export const SCROLL_SHIELD_CSS = `
  ${SCROLLING}::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 198;
  }
  ${SCROLLING} .c-virtual_list__item--sticky {
    pointer-events: none;
  }
`;

export type ScrollingRewriter = RuleRewriter & { restore(): void };

export function scrollingRewriter(onEdit: () => void): ScrollingRewriter {
  const edited = new Set<CSSStyleRule>();
  let pending: CSSStyleRule[] = [];
  const isTarget = (rule: CSSStyleRule) =>
    rule.selectorText === SCROLLING &&
    rule.style.length === 1 &&
    rule.style.getPropertyValue('pointer-events') === 'none' &&
    !rule.style.getPropertyPriority('pointer-events');
  return {
    visit(rule, selector = rule.selectorText) {
      if (selector !== SCROLLING) return undefined;
      if (!edited.has(rule) && isTarget(rule)) pending.push(rule);
      return selector;
    },
    flush() {
      const rules = pending.filter(isTarget);
      pending = [];
      if (!rules.length) return;
      if (!edited.size) onEdit();
      for (const rule of rules) {
        rule.style.removeProperty('pointer-events');
        edited.add(rule);
      }
    },
    discard() {
      pending = [];
    },
    restore() {
      pending = [];
      for (const rule of edited) rule.style.setProperty('pointer-events', 'none');
      edited.clear();
    },
    fingerprint: [SCROLLING, scrollingRewriter].join('\n'),
  };
}

export function composeRewriters(rewriters: (RuleRewriter | undefined)[]): RuleRewriter | undefined {
  const [first, ...rest] = rewriters.filter((rewriter): rewriter is RuleRewriter => !!rewriter);
  if (!rest.length) return first;
  return {
    visit(rule, selector = rule.selectorText) {
      let touched = false;
      for (const rewriter of rest) if (rewriter.visit(rule, selector) !== undefined) touched = true;
      return first.visit(rule, selector) ?? (touched ? selector : undefined);
    },
    flush() {
      first.flush();
      for (const rewriter of rest) rewriter.flush();
    },
    discard() {
      first.discard?.();
      for (const rewriter of rest) rewriter.discard?.();
    },
    fingerprint: [composeRewriters, ...[first, ...rest].map((rewriter) => rewriter.fingerprint ?? '')].join('\n'),
  };
}
