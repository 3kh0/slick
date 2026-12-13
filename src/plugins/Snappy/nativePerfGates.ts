// Opt into Slack's shipped-but-disabled native performance fast paths before
// Slack initializes. Each gate is matched structurally by both its enum entry
// value and its exported function name — never by minified export keys or
// module IDs — and the patcher self-disposes as soon as the registry module
// is patched.

type Gate = (...args: any[]) => any;

export type NativePerfGateSpec = {
  readonly name: string;
  readonly enumKey: string;
  readonly toggleName: string;
  readonly value: boolean | string;
};

export const NATIVE_PERF_GATES: readonly NativePerfGateSpec[] = [
  // Virtual list row memoization (skip ListFillFirstPaint / VirtualListGpuScroll /
  // MessagePaneDeferredList which split navigation into extra render passes)
  {
    name: 'shouldUseVirtualListPerfFixes',
    enumKey: 'VirtualListPerfFixes',
    toggleName: 'virtual_list_perf_fixes',
    value: true,
  },
  {
    name: 'shouldOptimizeListItemFragmentMemo',
    enumKey: 'ListItemFragmentMemo',
    toggleName: 'list_item_fragment_memo',
    value: true,
  },
  // Overlay / modal isolation (avoids full-document style invalidation on body)
  {
    name: 'shouldUseOverlayPortalRoot',
    enumKey: 'OverlayPortalRoot',
    toggleName: 'overlay_portal_root',
    value: true,
  },
  // Boot, lazy chunks, and memory hygiene (skip LazyStyles, which unuses/re-inserts
  // stylesheets across channel switches and rebuilds Blink's 50k-rule style index)
  {
    name: 'getHuddleRuntimeLoadTiming',
    enumKey: 'HuddlesLazyMediaRuntime',
    toggleName: 'huddles_lazy_media_runtime',
    value: 'on_demand',
  },
  {
    name: 'shouldSkipIneligibleBootStateMachines',
    enumKey: 'BootStateMachinesSkipIneligible',
    toggleName: 'boot_state_machines_skip_ineligible',
    value: true,
  },
  {
    name: 'shouldUseNonBlockingAppDmPreload',
    enumKey: 'NonBlockingAppDmPreload',
    toggleName: 'non_blocking_app_dm_preload',
    value: true,
  },
  {
    name: 'shouldRenderPreloadedLazySynchronously',
    enumKey: 'PreloadedLazySyncRender',
    toggleName: 'preloaded_lazy_sync_render',
    value: true,
  },
  {
    name: 'shouldDetachRightClickedNodes',
    enumKey: 'DetachRightClickedNodes',
    toggleName: 'detach_right_clicked_nodes',
    value: true,
  },
  // Input, search, and composer responsiveness
  {
    name: 'shouldFlushStoreAfterKeyPaint',
    enumKey: 'StoreFlushAfterKeyPaint',
    toggleName: 'store_flush_after_key_paint',
    value: true,
  },
  {
    name: 'shouldTakeComposerFormatsFromLastChange',
    enumKey: 'ComposerFormatsFromLastChange',
    toggleName: 'composer_formats_from_last_change',
    value: true,
  },
  {
    name: 'shouldSkipEmptyFrecencyHistory',
    enumKey: 'FrecencyEmptyListFastPath',
    toggleName: 'omni_frecency_empty_list_fast_path',
    value: true,
  },
  {
    name: 'shouldUseEmojiSearchWorker',
    enumKey: 'EmojiSearchWorker',
    toggleName: 'emoji_search_worker',
    value: true,
  },
  {
    name: 'shouldResolveListDateFiltersOnce',
    enumKey: 'ListsDateFilterResolveOnce',
    toggleName: 'lists_date_filter_resolve_once',
    value: true,
  },
  {
    name: 'shouldLookUpTabAvatarEditorOnlyToFlash',
    enumKey: 'CanvasTabAvatarEditorOnFlash',
    toggleName: 'canvas_tab_avatar_editor_on_flash',
    value: true,
  },
] as const;

const gateByName = new Map<string, NativePerfGateSpec>(NATIVE_PERF_GATES.map((spec) => [spec.name, spec]));

function makeConstantGate(name: string, result: boolean | string): Gate {
  const fn = function slickNativePerfGate() {
    return result;
  };
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  return fn;
}

export function createNativePerfGatePatcher(
  onMatched?: () => void,
  specs: readonly NativePerfGateSpec[] = NATIVE_PERF_GATES,
): (namespace: any) => any | undefined {
  const byName = specs === NATIVE_PERF_GATES ? gateByName : new Map(specs.map((s) => [s.name, s]));
  if (byName.size === 0) return () => undefined;

  const wrappers = new WeakMap<Gate, Gate>();
  const wrapGate = (original: Gate, result: boolean | string): Gate => {
    let wrapped = wrappers.get(original);
    if (!wrapped) {
      wrapped = makeConstantGate(original.name, result);
      wrappers.set(original, wrapped);
    }
    return wrapped;
  };

  return (namespace) => {
    if (!namespace || typeof namespace !== 'object') return;

    let enumObj: Record<string, unknown> | undefined;
    let gates: { key: string; spec: NativePerfGateSpec }[] | undefined;

    for (const key in namespace) {
      if (!Object.hasOwn(namespace, key)) continue;
      let value: unknown;
      try {
        value = namespace[key];
      } catch {
        continue;
      }
      if (typeof value === 'function') {
        const spec = byName.get(value.name);
        if (spec) (gates ??= []).push({ key, spec });
      } else if (!enumObj && value && typeof value === 'object') {
        // Quick structural check for Slack's performance toggle enum object.
        const record = value as Record<string, unknown>;
        if (
          record.AutoSizerPort === 'auto_sizer_port' ||
          record.VirtualListPerfFixes === 'virtual_list_perf_fixes' ||
          record.OverlayPortalRoot === 'overlay_portal_root'
        ) {
          enumObj = record;
        }
      }
    }

    if (!enumObj || !gates?.length) return;

    const descriptors = Object.getOwnPropertyDescriptors(namespace);
    let patchedCount = 0;

    for (const { key, spec } of gates) {
      if (Object.getOwnPropertyDescriptor(enumObj, spec.enumKey)?.value !== spec.toggleName) continue;
      const descriptor = descriptors[key];
      if (!descriptor) continue;
      if ('value' in descriptor && typeof descriptor.value === 'function') {
        descriptors[key] = { ...descriptor, value: wrapGate(descriptor.value, spec.value) };
        patchedCount++;
      } else if (descriptor.get) {
        const read = descriptor.get;
        const result = spec.value;
        descriptors[key] = {
          ...descriptor,
          get(this: unknown) {
            const val = Reflect.apply(read, this, []);
            return typeof val === 'function' ? wrapGate(val, result) : val;
          },
        };
        patchedCount++;
      }
    }

    if (!patchedCount) return;
    onMatched?.();
    const replacement = Object.create(Object.getPrototypeOf(namespace), descriptors);
    if (!Object.isExtensible(namespace)) Object.preventExtensions(replacement);
    return replacement;
  };
}
