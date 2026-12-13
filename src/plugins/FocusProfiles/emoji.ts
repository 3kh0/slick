export type EmojiIndex = { names: string[]; lower: string[]; urls: Map<string, string> };

/** Custom emoji plus the standard set, from `emoji.list` with `include_categories`. */
export function buildEmojiIndex(response: unknown): EmojiIndex {
  const data = (response && typeof response === 'object' ? response : {}) as Record<string, any>;
  const names = new Set<string>();
  for (const category of Array.isArray(data.categories) ? data.categories : []) {
    for (const name of Array.isArray(category?.emoji_names) ? category.emoji_names : [])
      if (typeof name === 'string' && name) names.add(name);
  }
  const custom: Record<string, unknown> = data.emoji && typeof data.emoji === 'object' ? data.emoji : {};
  const urls = new Map<string, string>();
  for (const [name, value] of Object.entries(custom)) {
    names.add(name);
    // Aliases point at another custom emoji, or at a standard one (no url).
    let target = value;
    for (let hops = 0; typeof target === 'string' && target.startsWith('alias:') && hops < 5; hops++)
      target = custom[target.slice(6)];
    if (typeof target === 'string' && target.startsWith('https://')) urls.set(name, target);
  }
  const sorted = [...names].toSorted();
  return { names: sorted, lower: sorted.map((name) => name.toLowerCase()), urls };
}

/** Prefix matches first, then names containing the query; at most `limit`, without scanning twice. */
export function searchEmoji(index: EmojiIndex, query: string, limit = 48): string[] {
  const term = query
    .trim()
    .toLowerCase()
    .replace(/^:+|:+$/g, '');
  if (!term) return index.names.slice(0, limit);
  const prefix: string[] = [];
  const contains: string[] = [];
  for (let i = 0; i < index.lower.length && prefix.length < limit; i++) {
    const name = index.lower[i];
    if (name.startsWith(term)) prefix.push(index.names[i]);
    else if (contains.length < limit && name.includes(term)) contains.push(index.names[i]);
  }
  return [...prefix, ...contains].slice(0, limit);
}

/** `smile`, `:smile:` or `:smile::skin-tone-2:` as Slack's `:name:` form. */
export function normalizeEmoji(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^:[^:\s]+:(?::skin-tone-[2-6]:)?$/.test(trimmed)) return trimmed.toLowerCase();
  return `:${trimmed.replace(/^:+|:+$/g, '').toLowerCase()}:`;
}
