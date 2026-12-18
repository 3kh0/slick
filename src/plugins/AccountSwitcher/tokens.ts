export type TokenPair = { xoxc: string; xoxd: string };
export type ParsedTokens = { pairs: TokenPair[]; lines: number[]; errors: { line: number; message: string }[] };

export const MAX_TOKEN_PAIRS = 100;
const XOXC = /xoxc-[A-Za-z0-9-]+/g;
const XOXD = /xoxd-[^\s,;"'`[\]()<>]+/g;
const XOXC_EXACT = new RegExp(`^${XOXC.source}$`);
const XOXD_EXACT = new RegExp(`^${XOXD.source}$`);

export function isTokenPair(value: unknown): value is TokenPair {
  if (!value || typeof value !== 'object') return false;
  const { xoxc, xoxd } = value as Record<string, unknown>;
  return (
    typeof xoxc === 'string' &&
    XOXC_EXACT.test(xoxc) &&
    xoxc.length <= 1024 &&
    typeof xoxd === 'string' &&
    XOXD_EXACT.test(xoxd) &&
    xoxd.length <= 4096
  );
}

/** Reads `xoxc,xoxd` lines; brackets, quotes, other separators and either order are fine. */
export function parseTokenPairs(text: string): ParsedTokens {
  const pairs: TokenPair[] = [];
  const lines: number[] = [];
  const errors: ParsedTokens['errors'] = [];
  const seen = new Map<string, number>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const xoxc = line.match(XOXC) ?? [];
    const xoxd = line.match(XOXD) ?? [];
    if (xoxc.length !== 1 || xoxd.length !== 1) {
      const message =
        !xoxc.length && !xoxd.length
          ? 'No tokens found'
          : !xoxc.length
            ? 'Missing the xoxc token'
            : !xoxd.length
              ? 'Missing the xoxd cookie'
              : 'Put one account on each line';
      errors.push({ line: index + 1, message });
      return;
    }
    const pair = { xoxc: xoxc[0]!, xoxd: xoxd[0]! };
    if (!isTokenPair(pair)) return void errors.push({ line: index + 1, message: 'Token is too long' });
    const first = seen.get(pair.xoxc);
    if (first) return void errors.push({ line: index + 1, message: `Same xoxc token as line ${first}` });
    seen.set(pair.xoxc, index + 1);
    pairs.push(pair);
    lines.push(index + 1);
  });
  if (pairs.length > MAX_TOKEN_PAIRS) {
    errors.push({ line: 0, message: `Add at most ${MAX_TOKEN_PAIRS} accounts at a time` });
    pairs.length = lines.length = MAX_TOKEN_PAIRS;
  }
  return { pairs, lines, errors };
}

/** Cookie values must be URL-encoded; a decoded `d` cookie has raw `/`, `+` and `=`. */
export function cookieValue(xoxd: string): string {
  return /^[A-Za-z0-9%._~-]+$/.test(xoxd) ? xoxd : encodeURIComponent(xoxd);
}
