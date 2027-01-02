import type { CallSurface } from './callNavigation.ts';
import { CALL_WINDOW_CSS } from './styles.ts';

type Surface = Pick<Window, 'name' | 'document' | 'close' | 'focus' | 'addEventListener' | 'removeEventListener'>;

export type WindowSurface = Exclude<CallSurface, 'slack'>;

export function createCallPresentation({
  document,
  open,
  mount,
  onClose,
  onBlocked,
  onSurfaceChange = () => {},
  onAutoPipChange = () => {},
  onRestorePopout,
  focusPip,
}: {
  document: Document;
  open: (surface: WindowSurface, automatic?: boolean) => Surface | null;
  mount: (document: Document, surface: CallSurface, automatic?: boolean) => () => void;
  /** The call's own window was closed; the call moves into Slack right after. */
  onClose: () => void;
  onBlocked: () => void;
  onSurfaceChange?: (surface: CallSurface) => void;
  onAutoPipChange?: (visible: boolean) => void;
  onRestorePopout?: (frameName: string) => void;
  focusPip?: (frameName: string) => void;
}) {
  let popup: Surface | null = null;
  let unmount: (() => void) | null = null;
  let surface: CallSurface = 'slack';
  let preferred: CallSurface = 'slack';
  let lastFull: CallSurface = 'slack';
  let autoPip = false;
  let presenting = false;
  let preview: { window: Surface; unmount: () => void } | null = null;
  let pending: ReturnType<typeof setTimeout> | undefined;

  const appFocused = () => document.hasFocus() || !!popup?.document.hasFocus();

  function onFocus() {
    if (!presenting) dismissPreview();
  }

  function dismissPreview(event?: Event) {
    clearTimeout(pending);
    if (!preview) return;
    const previous = preview;
    preview = null;
    previous.window.removeEventListener('pagehide', dismissPreview);
    previous.unmount();
    if (event?.type !== 'pagehide') previous.window.close();
    onAutoPipChange(false);
  }

  // Keep the full view mounted so returning to it preserves the stage, sidebar and history.
  function onBlur() {
    if ((!autoPip && !presenting) || preview || surface === 'pip') return;
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (!presenting && appFocused()) return;
      const window = open('pip', true);
      if (!window) return;
      preview = { window, unmount: mount(window.document, 'pip', true) };
      window.addEventListener('pagehide', dismissPreview);
      onAutoPipChange(true);
    }, 150);
  }

  function setAutoPip(enabled: boolean, sharing = false) {
    autoPip = enabled;
    const wasPresenting = presenting;
    presenting = sharing;
    if (presenting) onBlur();
    else if (!enabled || (wasPresenting && appFocused())) dismissPreview();
  }

  function release() {
    for (const owner of [popup, document.defaultView]) {
      owner?.removeEventListener('blur', onBlur);
      owner?.removeEventListener('focus', onFocus);
    }
    dismissPreview();
    unmount?.();
    unmount = null;
    const previous = popup;
    popup = null;
    previous?.removeEventListener('pagehide', closed);
    return previous;
  }

  function attach(next: CallSurface, window: Surface | null) {
    popup = window;
    surface = window ? next : 'slack';
    popup?.addEventListener('pagehide', closed);
    for (const owner of [popup, document.defaultView]) {
      owner?.addEventListener('blur', onBlur);
      owner?.addEventListener('focus', onFocus);
    }
    unmount = mount(popup?.document ?? document, surface);
    onSurfaceChange(surface);
    if (presenting) onBlur();
  }

  function closed() {
    release();
    onClose();
    attach('slack', null);
  }

  function dispose() {
    release()?.close();
    preferred = lastFull = surface = 'slack';
    onSurfaceChange('slack');
  }

  /** Never focuses Slack's own window: only a popped-out or picture-in-picture window comes forward. */
  function show(next: CallSurface) {
    if (!presenting) dismissPreview();
    preferred = next;
    if (next !== 'pip') lastFull = next;
    if (unmount && next === surface) {
      if (popup && next === 'pip' && focusPip) focusPip(popup.name);
      else popup?.focus();
      return;
    }
    const window = next === 'slack' ? null : open(next);
    if (next !== 'slack' && !window) {
      preferred = lastFull = 'slack';
      onBlocked();
    }
    release()?.close();
    attach(next, window);
    if (next !== 'pip' || !focusPip) popup?.focus();
  }

  function bringForward(next: CallSurface) {
    show(next);
    // The page's own focus() doesn't reliably raise the window in Electron.
    if (popup && surface === 'popout') onRestorePopout?.(popup.name);
  }

  return {
    show,
    dispose,
    setAutoPip,
    surface: () => surface,
    showInSlack() {
      show('slack');
      // A share normally keeps a floating toolbar even with Slack in front.
      dismissPreview();
    },
    restore: () => bringForward(preferred),
    restoreFull: () => bringForward(preview ? surface : lastFull),
  };
}

export function prepareCallDocument(source: Document, target: Document): () => void {
  target.title = 'Huddle — Slick';
  const base = target.createElement('style');
  base.textContent =
    CALL_WINDOW_CSS +
    '\nhtml,body{margin:0;width:100%;height:100%;overflow:hidden}body{background:var(--dt_color-base-pry,#1a1d21);color:var(--dt_color-content-pry,#fff)}';
  target.head.appendChild(base);
  // Slack loads stylesheets with its chunks (the thread pane's among them), so keep copying new ones.
  const copied = new Set<string>();
  const copySheets = () => {
    for (const sheet of source.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
      if (copied.has(sheet.href)) continue;
      copied.add(sheet.href);
      target.head.insertBefore(sheet.cloneNode(true), base);
    }
  };
  copySheets();

  let frame = 0;
  const view = source.defaultView!;
  const sync = () => {
    frame = 0;
    const styles = view.getComputedStyle(source.body);
    for (let index = 0; index < styles.length; index++) {
      const name = styles[index];
      if (name.startsWith('--dt_color-') || name.startsWith('--sk_'))
        target.body.style.setProperty(name, styles.getPropertyValue(name), 'important');
    }
    target.body.classList.toggle('sk-client-theme--dark', source.body.classList.contains('sk-client-theme--dark'));
    target.body.classList.toggle('sk-client-theme--light', source.body.classList.contains('sk-client-theme--light'));
  };
  const schedule = () => {
    if (!frame) frame = view.requestAnimationFrame(sync);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(source.body, { attributes: true, attributeFilter: ['class', 'style'] });
  observer.observe(source.head, { childList: true, characterData: true, subtree: true });
  const sheets = new MutationObserver(copySheets);
  sheets.observe(source.head, { childList: true });
  sync();
  return () => {
    observer.disconnect();
    sheets.disconnect();
    if (frame) view.cancelAnimationFrame(frame);
  };
}
