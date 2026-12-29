// Strip tracking parameters by transforming the composer's Delta before Slack
// converts it (`onMessageSendDelta`). Rules come from the main half, since the
// Slack page cannot reach GitHub.

import { SlickPlugin, type Delta } from '$slick';
import { codeBlockRuns } from '../../shared/delta.ts';
import { cleanText, cleanUrl, compileExtraRules, type ExtraRule, type Provider } from './clean.ts';
import { compileProviders } from './clean.ts';
import * as meta from './meta.ts';
import { patchClipboard, type ClipboardPrototype } from './paste.ts';

export default class ClearURLs extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = ['onMessageSendDelta'] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly authors = meta.authors;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['extraRules'];

  private providers: Provider[] = [];
  private extra: ExtraRule[] = compileExtraRules(this.config.extraRules);
  private clipboards = new Map<ClipboardPrototype, () => void>();
  private pasteListeners: (() => void)[] = [];

  start() {
    // Registered before the rules arrive; with none it's a no-op.
    this.api.onMessageSendDelta((delta) => this.clean(delta));
    const watchDocument = (doc: Document) => {
      const patchEditor = (target: EventTarget | null) => {
        const container = (target as Element | null)?.closest?.('.ql-container') as
          | (Element & { __quill?: { getModule(name: string): unknown } })
          | null;
        const clipboard = container?.__quill?.getModule('clipboard');
        const proto = clipboard && Object.getPrototypeOf(clipboard);
        if (typeof proto?.preparePastedDelta !== 'function' || this.clipboards.has(proto)) return;
        this.clipboards.set(
          proto,
          patchClipboard(proto, (url) => cleanUrl(url, this.providers, this.extra)),
        );
      };
      const focus = (event: FocusEvent) => patchEditor(event.target);
      doc.addEventListener('focusin', focus, true);
      this.pasteListeners.push(() => doc.removeEventListener('focusin', focus, true));
      patchEditor(doc.activeElement);
    };
    watchDocument(document);
    this.api.onDocument(watchDocument);
    void this.loadRules();
  }

  stop() {
    for (const dispose of this.pasteListeners) dispose();
    for (const dispose of this.clipboards.values()) dispose();
    this.pasteListeners = [];
    this.clipboards.clear();
  }

  onSettingsChange() {
    this.extra = compileExtraRules(this.config.extraRules);
  }

  private async loadRules() {
    try {
      const data = await this.api.main.call<unknown>('rules');
      if (this.api.signal.aborted) return;
      this.providers = compileProviders(data);
      this.log(`${this.providers.length} providers loaded`);
    } catch (error) {
      this.log('could not load rules; extra rules only', error);
    }
  }

  private clean(delta: Delta): Delta {
    if (!this.providers.length && !this.extra.length) return delta;

    let fenced = false;
    const runs = codeBlockRuns(delta.ops);
    for (const [index, op] of delta.ops.entries()) {
      const insert = (op as { insert?: unknown }).insert;
      // Object inserts are embeds; code is left alone even if it contains a URL.
      const code = op.attributes?.code === true || op.attributes?.['code-block'] === true;
      const touchesFence = typeof insert === 'string' && (fenced || insert.includes('```'));
      if (typeof insert === 'string' && !code) {
        let cleaned = '';
        for (const { text, codeBlock } of runs[index]) {
          if (codeBlock) {
            cleaned += text;
            continue;
          }
          cleaned += this.cleanOutsideFences(text, fenced);
          fenced = this.fenceState(text, fenced);
        }
        if (cleaned !== insert) (op as { insert?: unknown }).insert = cleaned;
      }

      // A link pasted over text carries the URL as an attribute, cleaned separately.
      const link = op.attributes?.link;
      if (typeof link === 'string' && !code && !touchesFence && !runs[index].some((run) => run.codeBlock)) {
        const cleaned = cleanUrl(link, this.providers, this.extra);
        if (cleaned !== link) op.attributes!.link = cleaned;
      }
    }

    return delta;
  }

  private cleanOutsideFences(text: string, initiallyFenced: boolean): string {
    let fenced = initiallyFenced;
    let at = 0;
    let out = '';
    for (let fence = text.indexOf('```'); fence !== -1; fence = text.indexOf('```', at)) {
      const part = text.slice(at, fence);
      out += fenced ? part : cleanText(part, this.providers, this.extra);
      out += '```';
      fenced = !fenced;
      at = fence + 3;
    }
    const rest = text.slice(at);
    return out + (fenced ? rest : cleanText(rest, this.providers, this.extra));
  }

  private fenceState(text: string, initiallyFenced: boolean): boolean {
    let fenced = initiallyFenced;
    for (let at = text.indexOf('```'); at !== -1; at = text.indexOf('```', at + 3)) fenced = !fenced;
    return fenced;
  }
}
