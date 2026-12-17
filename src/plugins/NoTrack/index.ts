// Stop telemetry generation using Slack's own unsampled/no-op paths, then
// block its transport. main.ts covers requests; this half covers page fetch,
// XMLHttpRequest and beacons, including loaders without network blocking.

import { SlickPlugin } from '$slick';
import { patchModuleExportEntries, stats } from '../../app/slack/webpack.ts';
import * as meta from './meta.ts';
import { suppressTelemetryPipelines } from './pipelines.ts';
import { isAutoTracer, setQuietLogs, stopAutoTracer } from './runtime.ts';
import { blockTelemetry } from './telemetry.ts';

const FACTORIES = new Set(['getGenericTracer', 'getGenericTelemeter', 'getNoopTelemeter']);
const isTarget = (value: unknown) => (typeof value === 'function' && FACTORIES.has(value.name)) || isAutoTracer(value);
const isComplete = (found: unknown[]) =>
  found.some(isAutoTracer) &&
  [...FACTORIES].every((name) => found.some((value) => typeof value === 'function' && value.name === name));

// Note targets as Slack's modules register, in registry order, so start()
// needn't walk every export. Late loaders that missed modules scan instead.
const recorded: unknown[] = [];
const recording = stats().modules === 0;
let stopRecording = () => {};
if (recording) {
  stopRecording = patchModuleExportEntries((_exports, { values }) => {
    for (const value of values) {
      try {
        if (isTarget(value) && !recorded.includes(value)) recorded.push(value);
      } catch {}
    }
    if (isComplete(recorded)) stopRecording();
  });
}

// Keep cleanup methods live so pre-existing metrics/marks can still be freed.
// measureAndClear delegates to the no-op measure and still clears its mark.
const METRIC_METHODS = [
  'recordMetric',
  'getRecordedMetrics',
  'mark',
  'getLatestMark',
  'store',
  'count',
  'measure',
  'logPerfTimingSections',
  'addExperiments',
  'createBeaconURLs',
] as const;

export default class NoTrack extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;

  private unblock: (() => void) | null = null;
  private pipelines: ReturnType<typeof suppressTelemetryPipelines> | null = null;
  private restoreAutoTracer: (() => void) | null = null;

  start() {
    setQuietLogs(localStorage, this.config.quietLogs);
    this.stopTelemetryWork();
    this.unblock = blockTelemetry(window, { beacons: this.config.blockBeacons });
    this.log(`telemetry requests blocked in page${this.config.blockBeacons ? ', beacons included' : ''}`);
  }

  private stopTelemetryWork() {
    try {
      // Missing internals fall back to transport blocking, without forcing
      // modules or leaving discovery polls.
      stopRecording();
      const found = recording && isComplete(recorded) ? recorded : this.api.getExport<unknown>(isTarget, true);
      const autoTracer = found.find(isAutoTracer);
      this.restoreAutoTracer = autoTracer ? stopAutoTracer(autoTracer) : null;
      const instances = new Map<string, unknown>();
      for (const factory of found) {
        if (typeof factory !== 'function' || instances.has(factory.name)) continue;
        try {
          instances.set(factory.name, factory());
        } catch {
          // One changed pipeline must not prevent the others from being stopped.
        }
      }
      this.pipelines = suppressTelemetryPipelines({
        tracer: instances.get('getGenericTracer'),
        telemeter: instances.get('getGenericTelemeter'),
        noopTelemeter: instances.get('getNoopTelemeter'),
        metricMethods: METRIC_METHODS,
      });
      this.log(
        `stopped ${this.pipelines.patched.length} telemetry methods${this.restoreAutoTracer ? ' and the AutoTracer' : ''}; transport blocking remains active`,
      );
    } catch (error) {
      this.log('telemetry internals unavailable; transport blocking remains active', error);
    }
  }

  stop() {
    setQuietLogs(localStorage, false);
    this.restoreAutoTracer?.();
    this.restoreAutoTracer = null;
    this.pipelines?.stop();
    this.pipelines = null;
    this.unblock?.();
    this.unblock = null;
  }
}
