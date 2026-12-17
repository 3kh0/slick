import { SlickPlugin, type SlackStore } from '$slick';
import { applyLocalePatches, slackLocaleFrom, type LocalePolicy } from './locale.ts';
import * as meta from './meta.ts';

// Slack's own strings already follow the language picked in Preferences, but
// every default-locale `Intl` call in the page follows the operating system
// instead, because Electron takes its locale from the OS. This plugin re-points
// that default at Slack's language, so relative times, dates, numbers and
// sorting in plugins and Slack code read consistently in one language.
export default class LocaleLock extends SlickPlugin<typeof meta.settings> {
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly requiredAPIs = ['redux'] as const;
  static readonly liveSettings = ['numbers', 'navigatorLanguage'] as const;

  private locale: string | undefined;
  private observedStore?: SlackStore | null;
  private unsubscribe?: () => void;
  private storePoll?: ReturnType<typeof setInterval>;
  private undoPatches?: () => void;
  private complained = false;

  private readonly policy: LocalePolicy = () => ({
    locale: this.locale,
    numbers: this.config.numbers !== false,
    navigator: this.config.navigatorLanguage !== false,
  });

  start() {
    this.undoPatches = applyLocalePatches(this.policy);
    this.watchStore();
    // Late-mounted Providers and replacement stores follow workspace switches.
    this.storePoll = setInterval(() => this.watchStore(), 500);
    this.api.signal.addEventListener('abort', () => this.stop(), { once: true });
  }

  stop() {
    if (this.storePoll) clearInterval(this.storePoll);
    this.storePoll = undefined;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.observedStore = undefined;
    this.undoPatches?.();
    this.undoPatches = undefined;
    if (this.locale !== undefined) {
      this.locale = undefined;
      this.api.redux.refresh();
    }
  }

  onSettingsChange(_changed: string[]) {
    this.api.redux.refresh();
  }

  private watchStore() {
    const store = this.api.redux.getStore();
    if (store === this.observedStore) return;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.observedStore = store;
    this.unsubscribe = store?.subscribe(this.syncLocale);
    this.syncLocale();
  }

  private syncLocale = () => {
    const bootData = this.api.redux.getRawState()?.bootData;
    const next = slackLocaleFrom(bootData);
    if (next === this.locale) return;
    this.locale = next;
    if (next) this.log(`following Slack language ${next}`);
    else if (bootData && !this.complained) {
      this.complained = true;
      this.log('no language in boot data; the system locale stands');
    }
    this.api.redux.refresh();
  };
}
