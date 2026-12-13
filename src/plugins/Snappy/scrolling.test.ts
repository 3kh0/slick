import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeRewriters, scrollingRewriter } from './scrolling.ts';
import type { RuleRewriter } from './transitions.ts';

function rule(selectorText: string, declarations: Record<string, [string, string?]>) {
  const props = new Map(Object.entries(declarations));
  return {
    selectorText,
    style: {
      get length() {
        return props.size;
      },
      getPropertyValue: (name: string) => props.get(name)?.[0] ?? '',
      getPropertyPriority: (name: string) => props.get(name)?.[1] ?? '',
      removeProperty: (name: string) => props.delete(name),
      setProperty: (name: string, value: string) => props.set(name, [value]),
    },
  } as unknown as CSSStyleRule;
}

test("removes only Slack's scrolling pointer-events rule, once per scan, and restores it", () => {
  let edits = 0;
  const rewriter = scrollingRewriter(() => edits++);
  const target = rule('.c-virtual_list__scroll_container--scrolling', { 'pointer-events': ['none'] });
  const important = rule('.c-virtual_list__scroll_container--scrolling', { 'pointer-events': ['none', 'important'] });
  const extra = rule('.c-virtual_list__scroll_container--scrolling', {
    'pointer-events': ['none'],
    opacity: ['1'],
  });
  const other = rule('.p-list_preview_board .c-virtual_list__scroll_container', { 'pointer-events': ['none'] });
  for (const r of [target, important, extra]) assert.equal(rewriter.visit(r), r.selectorText);
  assert.equal(rewriter.visit(other), undefined);
  assert.equal(target.style.getPropertyValue('pointer-events'), 'none');

  rewriter.flush();
  assert.equal(edits, 1);
  assert.equal(target.style.getPropertyValue('pointer-events'), '');
  for (const r of [important, extra, other]) assert.equal(r.style.getPropertyValue('pointer-events'), 'none');

  rewriter.visit(target);
  rewriter.flush();
  assert.equal(edits, 1);

  rewriter.restore();
  assert.equal(target.style.getPropertyValue('pointer-events'), 'none');
});

test('discarded scans change nothing', () => {
  const rewriter = scrollingRewriter(() => {});
  const target = rule('.c-virtual_list__scroll_container--scrolling', { 'pointer-events': ['none'] });
  rewriter.visit(target);
  rewriter.discard?.();
  rewriter.flush();
  assert.equal(target.style.getPropertyValue('pointer-events'), 'none');
});

test('composes rewriters, keeping the first one’s selector', () => {
  const calls: string[] = [];
  const make = (name: string, selector?: string) => ({
    visit: (r: CSSStyleRule) => (calls.push(`${name}.visit`), selector ?? r.selectorText),
    flush: () => calls.push(`${name}.flush`),
    discard: () => calls.push(`${name}.discard`),
  });
  assert.equal(composeRewriters([undefined, undefined]), undefined);
  const only = make('a');
  assert.equal(composeRewriters([undefined, only]), only);
  const both = composeRewriters([make('a', '.x'), make('b')])!;
  assert.equal(both.visit(rule('.y', {})), '.x');
  both.flush();
  both.discard?.();
  assert.deepEqual(calls, ['b.visit', 'a.visit', 'a.flush', 'b.flush', 'a.discard', 'b.discard']);
  const quiet: RuleRewriter = { visit: () => undefined, flush() {} };
  assert.equal(composeRewriters([quiet, quiet])!.visit(rule('.y', {})), undefined);
  assert.equal(composeRewriters([quiet, make('c')])!.visit(rule('.y', {})), '.y', 'any rewriter acting counts');
});
