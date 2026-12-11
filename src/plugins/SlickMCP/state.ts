const SECRET_KEY = /token|secret|passw(or)?d|cookie|credential|api_?key|^auth$|authorization/i;
const SECRET_VALUE = /^xox[a-z]-|^xoxe\./i;
const MAX_STRING = 2000;

export const STATE_LIMITS = { depth: 3, maxDepth: 8, maxBytes: 64 * 1024 } as const;

/** Follows a dot path. Works on slices that keep their data on the prototype. */
export function readPath(root: unknown, path: string): unknown {
  let value: any = root;
  for (const key of path.split('.').filter(Boolean)) {
    if (SECRET_KEY.test(key)) throw new Error(`"${key}" may hold credentials, so it can't be read`);
    if (value === null || value === undefined) return undefined;
    value = value[key];
  }
  return value;
}

/** JSON-safe copy with credentials redacted, bounded by depth and an approximate byte budget. */
export function snapshot(value: unknown, depth: number = STATE_LIMITS.depth, maxBytes: number = STATE_LIMITS.maxBytes) {
  let budget = maxBytes;
  let truncated = false;
  const ancestors = new WeakSet<object>();

  const walk = (current: unknown, level: number): unknown => {
    if (budget <= 0) {
      truncated = true;
      return '[truncated]';
    }
    if (current === null || current === undefined) return null;
    switch (typeof current) {
      case 'boolean':
      case 'number':
        budget -= 8;
        return Number.isFinite(current) || typeof current === 'boolean' ? current : String(current);
      case 'bigint':
        return String(current);
      case 'string': {
        if (SECRET_VALUE.test(current)) return '[redacted]';
        budget -= Math.min(current.length, MAX_STRING) + 2;
        if (current.length <= MAX_STRING) return current;
        truncated = true;
        return `${current.slice(0, MAX_STRING)}…`;
      }
      case 'function':
        return '[function]';
      case 'symbol':
        return String(current);
    }
    const object = current as Record<string, unknown>;
    if (ancestors.has(object)) return '[circular]';
    if (object instanceof Date) return object.toISOString();
    if (level >= depth) {
      truncated = true;
      return Array.isArray(object) ? `[array(${object.length})]` : '[object]';
    }
    ancestors.add(object);
    try {
      if (Array.isArray(object)) {
        const items: unknown[] = [];
        for (const item of object) {
          if (budget <= 0) {
            truncated = true;
            items.push(`[${object.length - items.length} more]`);
            break;
          }
          items.push(walk(item, level + 1));
        }
        return items;
      }
      if (object instanceof Map) return walk(Object.fromEntries(object), level);
      if (object instanceof Set) return walk([...object], level);
      const out: Record<string, unknown> = {};
      // for...in, not Object.keys: some Slack slices keep their entries on the prototype.
      for (const key in object) {
        if (budget <= 0) {
          truncated = true;
          break;
        }
        budget -= key.length + 4;
        out[key] = SECRET_KEY.test(key) ? '[redacted]' : walk(object[key], level + 1);
      }
      return out;
    } finally {
      ancestors.delete(object);
    }
  };

  return { value: walk(value, 0), truncated };
}
