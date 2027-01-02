// Ported from Taut's Owl Mode (MIT, github.com/jeremy46231/taut).

export const OWL_APPS: Readonly<Record<string, string>> = {
  A0C5L27PB9P: '',
  A0CDBA8FXDL: 'demo',
};

export type Block = Record<string, any>;
export type Owl = 'owl' | 'demo';
export type Owned = { key: string | null };
/** member id -> confession id -> its reply key, or null for an account hash */
export type Confessions = Record<string, Record<string, Owned>>;
export type Confirmation = { id: string; replyKey: string | null };

export function savedId(app: string, id: string): string {
  return OWL_APPS[app] ? `${OWL_APPS[app]}-${id}` : id;
}
export function parseSaved(saved: string) {
  const [, name = '', id = saved] = /^(?:([a-z]+)-)?(\d+)$/.exec(saved) ?? [];
  const app = Object.keys(OWL_APPS).find((key) => OWL_APPS[key] === name);
  return { app, demo: !!name, label: `${name ? `${name} ` : ''}#${id}` };
}
/** which owl a saved id belongs to */
export function owlOf(saved: string): Owl {
  return parseSaved(saved).demo ? 'demo' : 'owl';
}
/** the class that colors an element for `owl`, red for the demo */
export function themeClass(owl: Owl): string {
  return owl === 'demo' ? ' slick-owl-demo' : '';
}

/** owl's confirmation, in its modal or its DM, as shown when you submit */
export function parseConfirmation(blocks: unknown, app: string): Confirmation | undefined {
  if (!Array.isArray(blocks)) return;
  const text = blocks
    .map((block: Block) => block?.text?.text)
    .filter((t) => typeof t === 'string')
    .join('\n');
  const number = /(?:Post|Confession) #(\d+)/.exec(text)?.[1];
  if (!number) return;
  const id = savedId(app, number);
  const key = /Your private reply key:\n([0-9a-f]{64})/.exec(text)?.[1];
  if (key) return { id, replyKey: key };
  if (text.includes('recognized through its salted hash')) {
    return { id, replyKey: null };
  }
}
