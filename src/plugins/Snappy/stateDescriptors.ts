// Opt into Slack's existing native fast paths without replacing its
// implementation or writing stored experiment assignments. The caller installs
// this patcher before Slack initializes; these choices apply for that boot.

import type { ExportEntries } from '../../app/slack/webpack.ts';

type Gate = (...args: any[]) => any;

const gateSpecs = [
  {
    option: 'sharedStateDescriptors',
    name: 'shouldShareReduxStateDescriptors',
    enumKey: 'ReduxSharedStateDescriptors',
    toggleName: 'redux_shared_state_descriptors',
  },
  {
    option: 'stableSelectorShapes',
    name: 'shouldUseHotPathStableShapes',
    enumKey: 'HotPathStableShapes',
    toggleName: 'hot_path_stable_shapes',
  },
  {
    option: 'nativeFastPaths',
    name: 'shouldUseVirtualListPerfFixes',
    enumKey: 'VirtualListPerfFixes',
    toggleName: 'virtual_list_perf_fixes',
  },
  {
    option: 'nativeFastPaths',
    name: 'shouldUseSidebarRowViewModel',
    enumKey: 'SidebarRowViewModel',
    toggleName: 'sidebar_row_view_model',
  },
] as const;

export type NativeStateGateOptions = Partial<Record<(typeof gateSpecs)[number]['option'], boolean>>;

const sourcePatterns = gateSpecs.map(
  ({ name, enumKey }) =>
    new RegExp(
      `^function\\s+${name}\\s*\\([^)]*\\)\\s*\\{\\s*return\\s+[$\\w]+\\s*\\(\\s*[$\\w]+\\s*\\.\\s*${enumKey}\\s*(?:,\\s*(?:\\.\\.\\.)?[$\\w]+\\s*)*\\)\\s*;?\\s*\\}$`,
    ),
);

/** Snapshot the requested options; changing settings requires a renderer reload. */
export function createNativeStateGatePatcher(
  options: NativeStateGateOptions,
): (namespace: object, entries: ExportEntries) => object | undefined {
  const enabled = gateSpecs.map(({ option }) => options[option] === true);
  if (!enabled.some(Boolean)) return () => undefined;

  const recognizedGates = new WeakMap<Gate, number>();
  const wrappers = new WeakMap<Gate, Gate>();

  const recognizeGate = (value: unknown): number | undefined => {
    if (typeof value !== 'function') return;
    try {
      const index = gateSpecs.findIndex((spec, i) => enabled[i] && value.name === spec.name);
      if (index === -1) return;
      const gate = value as Gate;
      const known = recognizedGates.get(gate);
      if (known === index) return index;
      // Require the observed direct session-toggle call, not just a name or enum
      // text in a comment/string. Different implementations retain native behavior.
      if (!sourcePatterns[index].test(Function.prototype.toString.call(gate))) return;
      recognizedGates.set(gate, index);
      return index;
    } catch {
      return;
    }
  };

  const wrapGate = (original: Gate): Gate => {
    let wrapped = wrappers.get(original);
    if (!wrapped) {
      wrapped = function slickNativeStateGate() {
        return true;
      };
      Object.defineProperty(wrapped, 'name', { value: original.name, configurable: true });
      wrappers.set(original, wrapped);
    }
    return wrapped;
  };

  return (namespace, { keys, values }) => {
    // Look for the toggle enum first so other modules' functions are never read.
    let recognizedEnums = 0;
    for (const value of values) {
      if (!value || typeof value !== 'object') continue;
      for (let i = 0; i < gateSpecs.length; i++) {
        const spec = gateSpecs[i];
        if (!enabled[i]) continue;
        try {
          if (
            Object.hasOwn(value, spec.enumKey) &&
            Object.getOwnPropertyDescriptor(value, spec.enumKey)?.value === spec.toggleName
          ) {
            recognizedEnums |= 1 << i;
          }
        } catch {
          // An unrelated lazy export must not prevent Slack's module loading.
        }
      }
    }
    if (!recognizedEnums) return;

    let gates: { key: string; index: number }[] | undefined;
    for (let k = 0; k < values.length; k++) {
      const index = recognizeGate(values[k]);
      if (index !== undefined && recognizedEnums & (1 << index)) (gates ??= []).push({ key: keys[k], index });
    }
    if (!gates) return;

    const checkedGate = (value: unknown): unknown => {
      const index = recognizeGate(value);
      return index !== undefined && recognizedEnums & (1 << index) ? wrapGate(value as Gate) : value;
    };
    const descriptors = Object.getOwnPropertyDescriptors(namespace);
    for (const { key } of gates) {
      const descriptor = descriptors[key];
      if (!descriptor) continue;
      if ('value' in descriptor) {
        descriptors[key] = { ...descriptor, value: checkedGate(descriptor.value) };
      } else {
        const read = descriptor.get;
        if (!read) continue;
        descriptors[key] = {
          ...descriptor,
          get(this: unknown) {
            return checkedGate(Reflect.apply(read, this, []));
          },
        };
      }
    }
    const replacement = Object.create(Object.getPrototypeOf(namespace), descriptors);
    if (!Object.isExtensible(namespace)) Object.preventExtensions(replacement);
    return replacement;
  };
}
