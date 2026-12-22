// The theme and custom CSS as last shown, kept so the next launch can paint with them before slick.js loads.

const KEY = 'slick:boot-styles';
const MAX_LENGTH = 512 * 1024;
const NAMES = ['theme', 'user'] as const;
type Name = (typeof NAMES)[number];

function read(): Partial<Record<Name, string>> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function rememberBootStyle(name: Name, css: string | null): void {
  try {
    if (__SLICK_LOADER__ !== 'electron') return;
    const styles = read();
    if ((styles[name] ?? '') === (css ?? '')) return;
    if (css) styles[name] = css;
    else delete styles[name];
    const text = JSON.stringify(styles);
    if (text.length > MAX_LENGTH) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, text);
  } catch {}
}

/** Adds the remembered sheets once there is a head; setStyle adopts, updates or removes them by key. */
export function injectBootStyles(): void {
  const styles = read();
  const names = NAMES.filter((name) => typeof styles[name] === 'string' && styles[name]);
  if (!names.length) return;
  const inject = () => {
    if (!document.head) return false;
    for (const name of names) {
      if (document.querySelector(`style[data-slick-style="${name}"]`)) continue;
      const element = document.createElement('style');
      element.dataset.slickStyle = name;
      element.textContent = styles[name]!;
      document.head.appendChild(element);
    }
    return true;
  };
  if (inject()) return;
  const observer = new MutationObserver(() => {
    if (inject()) observer.disconnect();
  });
  observer.observe(document, { childList: true, subtree: true });
}
