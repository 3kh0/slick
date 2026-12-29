// Keys and links match Taut's author registry (github.com/jeremy46231/taut, shared/authors.ts).

export type Author = { name: string; url?: string };

export const AUTHORS: Record<string, Author> = {
  jeremy: { name: 'Jeremy', url: 'https://jeremywoolley.com' },
  rowan: { name: 'Rowan', url: 'https://3kh0.net' },
  ani: { name: 'Ani', url: 'https://github.com/anirudhb' },
  sahil: { name: 'Sahil', url: 'https://sahil.ink' },
  miggy: { name: 'Miggy', url: 'https://shymike.dev' },
  scooter: { name: 'Scooter', url: 'https://github.com/scooterthedev' },
  cyril: { name: 'Cyril', url: 'https://github.com/CyrilSLi' },
  izie: { name: 'Izie', url: 'https://izie.top' },
  adryd: { name: 'adryd', url: 'https://adryd.com' },
};

/** Registry keys or bare names; a plain string is shown as written. */
export type PluginAuthors = string | readonly string[];

export function resolveAuthors(authors: PluginAuthors | undefined): Author[] {
  if (!authors) return [];
  if (typeof authors === 'string') return [{ name: authors }];
  return authors.map((key) => (Object.hasOwn(AUTHORS, key) ? AUTHORS[key] : { name: key }));
}
