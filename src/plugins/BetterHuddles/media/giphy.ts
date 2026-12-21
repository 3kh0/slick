export function isGif(value: string) {
  if (typeof value !== 'string' || value.length > 1800) return false;
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^(?:media\d*|i)\.giphy\.com$/i.test(u.hostname)
    );
  } catch {
    return false;
  }
}
