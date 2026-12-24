// Burmese, Tibetan and pointed Hebrew stack more marks per letter than the generic accents ever need.
const ACCENT = '[\\u0300-\\u036F\\u1AB0-\\u1AFF\\u1DC0-\\u1DFF\\u20D0-\\u20FF\\uFE20-\\uFE2F]';
const ACCENTS = new RegExp(`(${ACCENT}{3})${ACCENT}+`, 'g');
const MARKS = /(\p{M}{8})\p{M}+/gu;

export function cleanZalgo<T>(value: T): T {
  if (typeof value === 'string') return value.replace(ACCENTS, '$1').replace(MARKS, '$1') as T;
  if (!value || typeof value !== 'object') return value;
  let copy: Record<string, unknown> | undefined;
  for (const [key, child] of Object.entries(value)) {
    const next = cleanZalgo(child);
    if (next === child) continue;
    copy ??= (Array.isArray(value) ? [...value] : { ...value }) as Record<string, unknown>;
    copy[key] = next;
  }
  return (copy ?? value) as T;
}
