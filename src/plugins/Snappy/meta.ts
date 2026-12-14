import type { PluginCategory, SettingsSchema } from '../../shared/settings.ts';

export const id = 'Snappy';
export const pluginName = 'Snappy';
export const description = 'Make Slack feel more responsive by disabling animations and other slow features';
export const category: PluginCategory = 'app';
export const defaultEnabled = true;

export const settings = {
  optimizeStateTracking: {
    type: 'boolean',
    label: 'Faster navigation',
    description: 'Reduce work when navigating Slack. Restart to apply, including when disabling Snappy or Slick.',
    default: true,
    restartRequired: true,
  },
  optimizeDuplicateStyles: {
    type: 'boolean',
    label: 'Reduce duplicate stylesheets (experimental)',
    description: 'Skip identical copies of Slack styles to reduce rendering work',
    default: false,
  },
  optimizeResize: {
    type: 'boolean',
    label: 'Smooth window resizing',
    description: "Pause Slack's layout work while a window edge is being dragged, and let it catch up once",
    default: true,
  },
  optimizeSelectors: {
    type: 'boolean',
    label: 'Faster style updates',
    description: "Rewrite Slack's slowest CSS selectors into equivalent ones Chromium can index",
    default: true,
  },
  optimizeScrolling: {
    type: 'boolean',
    label: 'Smoother scroll starts',
    description: 'Stop Slack from restyling every visible message each time a scroll starts and stops',
    default: true,
  },
  skipAnimations: {
    type: 'boolean',
    label: 'Skip entrance animations',
    description:
      "Finish Slack's short slide and fade animations at once. Loading, highlight and timed animations still play",
    default: true,
  },
  disableAnimations: {
    type: 'boolean',
    label: 'Turn off all animations',
    description: 'Stop every Slack animation and transition, including loading spinners and highlights',
    default: false,
  },
  optimizeSearch: {
    type: 'boolean',
    label: 'Faster Quick Switcher search',
    description: "Score Quick Switcher matches with an exact, faster copy of Slack's own matcher",
    default: true,
  },
  optimizeModals: {
    type: 'boolean',
    label: 'Faster popups',
    description: 'Stop the Quick Switcher and other popups from restyling the whole window when they open and close',
    default: true,
  },
  ignoreGpuBlocklist: {
    type: 'boolean',
    label: 'Ignore GPU blocklist',
    description: 'Force hardware acceleration features that Chromium disabled for this GPU',
    default: false,
    restartRequired: true,
  },
  disableCrashReporter: {
    type: 'boolean',
    label: 'Disable crash reporter',
    description: 'Prevent Slack from starting Crashpad and adding crash metadata',
    default: true,
    restartRequired: true,
  },
  disableSpellcheck: {
    type: 'boolean',
    label: 'Disable composer spellcheck',
    description: 'Disable native spellchecking in Slack message composers',
    default: false,
  },
} as const satisfies SettingsSchema;

// A page extension cannot change the browser process or Slack's Crashpad.
export const { ignoreGpuBlocklist: _gpu, disableCrashReporter: _crash, ...browserSettings } = settings;
