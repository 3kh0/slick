// Keyed stylesheet injection: one owned <style> element per key.

type Sheet = {
  css: string;
  key?: string;
  elements: WeakMap<Document, HTMLStyleElement>;
};

// Navigated windows get their own Slick via the preload; pop-outs are
// about:blank windows with no preload, so styles are mirrored into them (see
// slack/childWindows.ts, which calls registerDocument).

const sheets = new Set<Sheet>();
const keyed = new Map<string, Sheet>();

const extraDocuments = new Set<Document>();
const documentListeners = new Set<(doc: Document) => void>();

function liveDocuments(): Document[] {
  for (const doc of extraDocuments) {
    if (!doc.defaultView || doc.defaultView.closed) extraDocuments.delete(doc);
  }
  return [document, ...extraDocuments];
}

export function registerDocument(doc: Document) {
  if (doc === document || extraDocuments.has(doc)) return;
  extraDocuments.add(doc);
  doc.defaultView?.addEventListener('pagehide', (event) => {
    // A cached page can return with the same document; keep its styles in sync.
    if (!event.persisted) extraDocuments.delete(doc);
  });
  for (const sheet of sheets) render(sheet, doc);
  for (const listener of documentListeners) notify(listener, doc);
}

function notify(listener: (doc: Document) => void, doc: Document) {
  try {
    listener(doc);
  } catch (error) {
    console.error('[slick] document listener threw:', error);
  }
}

export function onDocument(cb: (doc: Document) => void): () => void {
  documentListeners.add(cb);
  for (const doc of liveDocuments()) if (doc !== document) notify(cb, doc);
  return () => void documentListeners.delete(cb);
}

function findExisting(doc: Document, key?: string): HTMLStyleElement | null {
  if (key === undefined || typeof doc.querySelector !== 'function') return null;
  const safe =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(key) : key.replace(/["\\]/g, '\\$&');
  return doc.querySelector<HTMLStyleElement>(`style[data-slick-style="${safe}"]`);
}

function render(sheet: Sheet, doc: Document) {
  let element = sheet.elements.get(doc);
  if (!element) {
    const existing = findExisting(doc, sheet.key);
    if (existing) {
      element = existing;
      if (doc.head && (element.parentNode !== doc.head || element.nextElementSibling)) doc.head.appendChild(element);
    } else {
      element = doc.createElement('style');
      element.dataset.slickStyle = sheet.key ?? '';
      doc.head.appendChild(element);
    }
    sheet.elements.set(doc, element);
  }
  // Re-setting identical text still re-parses the sheet and invalidates style.
  if (element.textContent !== sheet.css) element.textContent = sheet.css;
}

function drop(sheet: Sheet) {
  for (const doc of liveDocuments()) {
    sheet.elements.get(doc)?.remove();
    sheet.elements.delete(doc);
  }
  sheets.delete(sheet);
  if (sheet.key !== undefined) keyed.delete(sheet.key);
}

/** Move a sheet added before Slack's own to the end of the head, so it still wins the cascade. */
export function raiseStyle(key: string): void {
  const sheet = keyed.get(key);
  if (!sheet) return;
  for (const doc of liveDocuments()) {
    const element = sheet.elements.get(doc);
    if (element) doc.head.appendChild(element);
  }
}

/**
 * Add or replace a stylesheet. A repeated `key` replaces in place; `null` css
 * removes it. Returns a disposer.
 */
export function setStyle(css: string | null, key?: string): () => void {
  let sheet = key === undefined ? undefined : keyed.get(key);

  if (css === null) {
    if (sheet) drop(sheet);
    else if (key !== undefined) for (const doc of liveDocuments()) findExisting(doc, key)?.remove();
    return () => {};
  }

  if (!sheet) {
    sheet = { css, key, elements: new WeakMap() };
    sheets.add(sheet);
    if (key !== undefined) keyed.set(key, sheet);
  }
  sheet.css = css;
  for (const doc of liveDocuments()) render(sheet, doc);

  const added = sheet;
  return () => drop(added);
}
