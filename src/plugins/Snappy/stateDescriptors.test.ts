import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNativeStateGatePatcher } from './stateDescriptors.ts';

const toggles = {
  VirtualListPerfFixes: 'virtual_list_perf_fixes',
  SidebarRowViewModel: 'sidebar_row_view_model',
  ScrollArea: 'scroll_area',
};

// Built from source text so the gates keep Slack's minified shape.
function slackGates(body = 'return c(l.VirtualListPerfFixes)') {
  return new Function(
    'c',
    'l',
    `return [function shouldUseVirtualListPerfFixes(){${body}}, function shouldUseSidebarRowViewModel(){return c(l.SidebarRowViewModel)}, function shouldUseScrollArea(){return c(l.ScrollArea)}]`,
  )(() => false, toggles) as [() => unknown, () => unknown, () => unknown];
}

function patch(options: Parameters<typeof createNativeStateGatePatcher>[0], exports: object): any {
  const keys = Object.keys(exports);
  return createNativeStateGatePatcher(options)(exports, { keys, values: keys.map((key) => (exports as any)[key]) });
}

function namespace(gates: (() => unknown)[], enumObject: object | null = toggles) {
  const exports: Record<string, unknown> = {};
  const values: Record<string, unknown> = { Rb: enumObject, gu: gates[0], Oo: gates[1], p4: gates[2] };
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(exports, key, { enumerable: true, get: () => value });
  }
  return exports;
}

test('forces recognized gates on and leaves others alone', () => {
  const gates = slackGates();
  const patched = patch({ nativeFastPaths: true }, namespace(gates));
  assert.ok(patched);
  assert.equal(patched.gu(), true);
  assert.equal(patched.gu.name, 'shouldUseVirtualListPerfFixes');
  assert.equal(patched.Oo(), true);
  assert.equal(patched.p4, gates[2]);
  assert.equal(patched.Rb, toggles);
});

test('keeps a gate whose source differs from a direct toggle read', () => {
  const gates = slackGates('return c(l.VirtualListPerfFixes)&&c(l.ScrollArea)');
  const patched = patch({ nativeFastPaths: true }, namespace(gates));
  assert.equal(patched.gu, gates[0]);
  assert.equal(patched.Oo(), true);
});

test('does nothing without the toggle enum or when disabled', () => {
  assert.equal(patch({ nativeFastPaths: true }, namespace(slackGates(), null)), undefined);
  const renamed = { ...toggles, VirtualListPerfFixes: 'x', SidebarRowViewModel: 'y' };
  assert.equal(patch({ nativeFastPaths: true }, namespace(slackGates(), renamed)), undefined);
  assert.equal(patch({ nativeFastPaths: false }, namespace(slackGates())), undefined);
});
