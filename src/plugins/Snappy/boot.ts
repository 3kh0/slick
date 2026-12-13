import type { SlickBridge } from '../../app/bridge.ts';
import { patchModuleByExportName } from '../../app/slack/webpack.ts';
import { record } from '../../shared/objects.ts';
import { resolveSettings } from '../../shared/settings.ts';
import * as meta from './meta.ts';
import { createNativeStateGatePatcher } from './stateDescriptors.ts';
import { createNativePerfGatePatcher } from './nativePerfGates.ts';
import { suppressTelemetryObservers } from './telemetryObserver.ts';
import {
  installInteractiveElementsOptimization,
  installModalBodyTrapKeep,
  installViewportMetricsCache,
} from './layoutCache.ts';
import { installRuntimePatches } from './runtimePatches.ts';

export const SNAPPY_OPT_IN = Symbol.for('slick.snappyOptIn');
export const SNAPPY_LATE = Symbol.for('slick.snappyLate');

type BootContext = Pick<SlickBridge, 'loader' | 'safeMode' | 'initialSettings'>;

/** Native consumers capture these gates during module initialization. */
export function shouldOptimizeStateTracking(bridge: BootContext, slackAlreadyLoaded: boolean): boolean {
  if (bridge.safeMode || slackAlreadyLoaded) return false;
  if (bridge.loader === 'extension') return (globalThis as Record<PropertyKey, unknown>)[SNAPPY_OPT_IN] === true;
  if (bridge.loader !== 'electron' && bridge.loader !== 'userscript') return false;
  if (typeof bridge.initialSettings !== 'string') return false;
  try {
    const stored: unknown = JSON.parse(bridge.initialSettings);
    if (!record(stored) || stored.enabled === false) return false;
    if (stored.enabled !== undefined && typeof stored.enabled !== 'boolean') return false;
    if (stored.plugins !== undefined && !record(stored.plugins)) return false;
    const plugin = record(stored.plugins) ? stored.plugins[meta.id] : undefined;
    if (plugin !== undefined && !record(plugin)) return false;
    if (plugin?.enabled !== undefined && typeof plugin.enabled !== 'boolean') return false;
    const settings = resolveSettings(meta.settings, meta.defaultEnabled, plugin);
    return settings.enabled && settings.optimizeStateTracking === true;
  } catch {
    return false;
  }
}

export function installStateTrackingOptimization(bridge: BootContext, slackAlreadyLoaded: boolean): void {
  // An unavailable snapshot or saved opt-out adds no module scanning.
  if (!shouldOptimizeStateTracking(bridge, slackAlreadyLoaded)) return;
  suppressTelemetryObservers();
  installViewportMetricsCache();
  installModalBodyTrapKeep();
  installInteractiveElementsOptimization();
  installRuntimePatches();
  patchModuleByExportName(
    ['shouldShareReduxStateDescriptors', 'shouldUseHotPathStableShapes'],
    createNativeStateGatePatcher({ sharedStateDescriptors: true, stableSelectorShapes: true }),
  );
  let stopPerfGates: (() => void) | undefined;
  stopPerfGates = patchModuleByExportName(
    ['shouldUseVirtualListPerfFixes', 'shouldUseOverlayPortalRoot'],
    createNativePerfGatePatcher(() => stopPerfGates?.()),
  );
}
