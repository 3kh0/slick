// Vietnamese, Thai, Indic scripts and emoji stack a few marks legitimately.
const STACK = /(\p{M}{3})\p{M}+/gu;

export function cleanZalgo<T>(value: T): T {
  if (typeof value === 'string') return value.replace(STACK, '$1') as T;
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
