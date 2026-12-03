// Only shows the message hover action toolbar while a configured key is held,
// keeping it visible while its overflow menu is open.

import { SlickPlugin } from '$slick';
import { buildCss, HELD_CLASS, isKeyHeld, KEY_NAMES, resolveHoldKey } from './helpers.ts';
import * as meta from './meta.ts';

export default class HoldForActions extends SlickPlugin<typeof meta.settings> {
  static readonly requiredAPIs = [] as const;
  static readonly id = meta.id;
  static readonly pluginName = meta.pluginName;
  static readonly description = meta.description;
  static readonly category = meta.category;
  static readonly defaultEnabled = meta.defaultEnabled;
  static readonly settings = meta.settings;
  static readonly liveSettings = ['key', 'threadsOnly'];

  private resets = new Set<() => void>();

  start(): void {
    this.api.setStyle(buildCss(this.config.threadsOnly === true), 'toolbar');
    this.watchDocument(document);
    this.api.onDocument((doc) => this.watchDocument(doc));
  }

  onSettingsChange(): void {
    this.api.setStyle(buildCss(this.config.threadsOnly === true), 'toolbar');
    for (const reset of this.resets) reset();
  }

  private watchDocument(doc: Document): void {
    const win = doc.defaultView;
    if (!win) return;

    let held = false;
    const setHeld = (next: boolean) => {
      if (next === held) return;
      held = next;
      doc.documentElement?.classList.toggle(HELD_CLASS, held);
    };
    const reset = () => setHeld(false);
    this.resets.add(reset);

    const onKeyDown = (event: KeyboardEvent) => {
      const key = resolveHoldKey(this.config.key);
      setHeld(event.key === KEY_NAMES[key] || isKeyHeld(event, key));
    };
    const onKeyUp = (event: KeyboardEvent) => {
      setHeld(isKeyHeld(event, resolveHoldKey(this.config.key)));
    };
    const onPointer = (event: PointerEvent) => {
      setHeld(isKeyHeld(event, resolveHoldKey(this.config.key)));
    };
    const onVisibilityChange = () => {
      if (doc.hidden) reset();
    };

    const ac = new AbortController();
    const cleanup = () => {
      ac.abort();
      this.api.signal.removeEventListener('abort', cleanup);
      this.resets.delete(reset);
      reset();
    };
    this.api.signal.addEventListener('abort', cleanup, { once: true });

    const { signal } = ac;
    win.addEventListener('keydown', onKeyDown, { capture: true, signal });
    win.addEventListener('keyup', onKeyUp, { capture: true, signal });
    win.addEventListener('pointermove', onPointer, { capture: true, passive: true, signal });
    win.addEventListener('pointerdown', onPointer, { capture: true, passive: true, signal });
    win.addEventListener('blur', reset, { signal });
    doc.addEventListener('visibilitychange', onVisibilityChange, { signal });
    win.addEventListener('pagehide', cleanup, { once: true, signal });
  }
}
