// Make Slack feel more responsive: CSS and resize gating here; spellcheck and
// Chromium switches are session/process-level and live in main.ts.

import { SlickPlugin } from '$slick';
import { getBridge } from '../../app/bridge.ts';
import { patchThunk } from '../../app/slack/redux.ts';
import * as meta from './meta.ts';
import { selectorRewriter } from './selectors.ts';
import { overrideTransitions } from './transitions.ts';
import { composerSpellcheck } from './spellcheck.ts';
import { suppressDuplicateStyles } from './duplicateStyles.ts';

const loader = getBridge()?.loader;
const browserLoader = loader === 'extension' || loader === 'userscript';

const QUIET_MS = 150;

const RESIZING = 'slick-resizing';
const LEFT_BASIS = '--slick-top-nav-left-basis';
// If Slack renames this, only the stand-in basis breaks; the top nav just
// holds its width until the drag ends.
const LEFT_CONTAINER = '.p-ia4_top_nav__left_container';

const TOP_NAV_CSS = `
  .${RESIZING} ${LEFT_CONTAINER} {
    flex-basis: var(${LEFT_BASIS}) !important;
  }
`;

// Pure telemetry consistency audits that sweep channels and call
// countUnreadMessages in the background solely to report metric spans.
const TELEMETRY_CONSISTENCY_THUNKS = [
  'sampleChannelListIntegrity',
  'sampleChannelListIntegrityIfStillSampleworthy',
  'sampleMessageTranscriptReadingIntegrity',
  'maybeSampleMessageConsistency',
  'maybeSampleMessageTranscriptIntegrity',
] as const;

type ScrollerProto = {
  setupScrollerResizeListener?: (opts?: { measure?: boolean }) => unknown;
};

function resolveComponentProto(component: unknown): ScrollerProto | null {
  let cur: any = component;
  for (let depth = 0; cur && depth < 6; depth++) {
    if (typeof cur.prototype?.setupScrollerResizeListener === 'function') return cur.prototype;
    if (cur.originalComponent) cur = cur.originalComponent;
    else if (cur.type) cur = cur.type;
    else if (cur.WrappedComponent) cur = cur.WrappedComponent;
    else if (cur.render) cur = cur.render;
    else break;
  }
  return null;
}

// Isolate Blink style and layout invalidation on Slack's virtualized rows and
// major workspace/portal boundaries without clipping overflow or trapping fixed
// overlays.
const CONTAINMENT_CSS = `
  .c-virtual_list__item {
    contain: layout style;
  }
  .p-channel_sidebar,
  .p-message_pane,
  [data-portal-root],
  .ReactModalPortal {
    contain: style;
  }
`;

export default class Snappy extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = browserLoader ? meta.browserSettings : meta.settings;
  static readonly liveSettings = ['disableSpellcheck'];
  // Chromium switches are read once at process start, so these cannot apply live.
  static readonly relaunchSettings = browserLoader ? [] : ['ignoreGpuBlocklist', 'disableCrashReporter'];

  /** [window width, Slack's basis], most recent last. */
  private samples: [number, number][] = [];
  private spellcheck: ReturnType<typeof composerSpellcheck> | null = null;

  start() {
    this.api.setStyle(CONTAINMENT_CSS, 'containment');

    // TextyInput.setupScrollerResizeListener synchronously reads clientHeight
    // and scrollHeight right before attaching a ResizeObserver that measures
    // the same node asynchronously on the next frame.
    let patchedScrollerProto: ScrollerProto | null = null;
    let origSetupScroller: ScrollerProto['setupScrollerResizeListener'];
    const patchTextyProto = (component: unknown) => {
      if (patchedScrollerProto) return;
      const proto = resolveComponentProto(component);
      if (!proto) return;
      origSetupScroller = proto.setupScrollerResizeListener;
      patchedScrollerProto = proto;
      const wrapped = function slickSetupScrollerResizeListener(this: unknown, opts?: { measure?: boolean }) {
        return origSetupScroller?.call(this, { ...opts, measure: false });
      };
      (wrapped as { __slickFast?: boolean }).__slickFast = true;
      proto.setupScrollerResizeListener = wrapped;
    };
    patchTextyProto(this.api.getRenderedComponent('TextyInput'));
    this.api.patchComponent('TextyInput', (Original) => {
      patchTextyProto(Original);
      return Original;
    });
    const thunkDisposers = TELEMETRY_CONSISTENCY_THUNKS.map((name) =>
      patchThunk(name, () => () => () => Promise.resolve(undefined)),
    );
    this.api.signal.addEventListener(
      'abort',
      () => {
        if (patchedScrollerProto && origSetupScroller) {
          patchedScrollerProto.setupScrollerResizeListener = origSetupScroller;
          patchedScrollerProto = null;
          origSetupScroller = undefined;
        }
        for (const dispose of thunkDisposers) dispose();
      },
      { once: true },
    );

    if (this.config.optimizeDuplicateStyles) {
      const duplicates = suppressDuplicateStyles();
      this.api.signal.addEventListener('abort', () => duplicates.stop(), { once: true });
    }
    if (this.api.loader === 'extension' || this.api.loader === 'userscript') {
      this.spellcheck = composerSpellcheck(document);
      this.spellcheck.update(this.config.disableSpellcheck === true);
      this.api.signal.addEventListener('abort', () => this.spellcheck?.dispose(), { once: true });
    }
    const selectors = this.config.optimizeSelectors ? selectorRewriter() : undefined;
    const transitions = overrideTransitions((css, key) => this.api.setStyle(css, key), selectors);
    this.api.signal.addEventListener(
      'abort',
      () => {
        transitions.stop();
        selectors?.restore();
      },
      { once: true },
    );

    // Not live: the gate is registered in start/stop, so toggling restarts.
    if (this.config.optimizeResize) {
      this.api.setStyle(TOP_NAV_CSS, 'top-nav');
      this.sampleLeftBasis();
      this.api.deferResizeWork({
        quietMs: QUIET_MS,
        onHoldChange: (holding) => this.onHoldChange(holding),
      });
      this.log('animations disabled, resize work deferred');
      return;
    }

    this.log('animations disabled');
  }

  stop() {
    this.spellcheck?.dispose();
    this.spellcheck = null;
    document.documentElement.classList.remove(RESIZING);
    document.documentElement.style.removeProperty(LEFT_BASIS);
  }

  onSettingsChange() {
    this.spellcheck?.update(this.config.disableSpellcheck === true);
  }

  // Slack sizes the top nav's left container from JS, so gating resize work
  // would freeze it. Its width is linear in window width, so two samples give
  // an equivalent calc() that costs nothing.
  private onHoldChange(holding: boolean) {
    const { classList, style } = document.documentElement;
    if (holding) {
      // Without a sampled basis the stand-in would be worse than freezing.
      if (style.getPropertyValue(LEFT_BASIS)) classList.add(RESIZING);
      return;
    }
    classList.remove(RESIZING);
    // Read after Slack re-renders its basis. Teardown also releases the hold,
    // so don't re-set the property after stop() cleared it.
    requestAnimationFrame(() => {
      if (this.api.signal.aborted) return;
      this.sampleLeftBasis();
    });
  }

  private sampleLeftBasis() {
    const container = document.querySelector<HTMLElement>(LEFT_CONTAINER);
    const basis = Number.parseFloat(container?.style.flexBasis ?? '');
    const width = window.innerWidth;
    if (!Number.isFinite(basis) || !width) return;

    const previous = this.samples.at(-1);
    if (previous && Math.abs(previous[0] - width) < 1) return;
    this.samples = [...this.samples, [width, basis] as [number, number]].slice(-2);

    const [first, last] = this.samples;
    let value = `calc(100vw * ${first[1] / first[0]})`;
    if (last) {
      const slope = (last[1] - first[1]) / (last[0] - first[0]);
      if (!(slope > 0)) return;
      value = `calc(${last[1]}px + ${slope} * (100vw - ${last[0]}px))`;
    }
    document.documentElement.style.setProperty(LEFT_BASIS, value);
  }
}
