export type ModifierKey = 'shift' | 'alt' | 'control' | 'meta';
export type ModifierEvent = Pick<KeyboardEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
export type ActionDescriptor = { id?: string; 'data-qa'?: string };
export type Rollup = Record<string, { timestamps?: unknown } | undefined>;

export const DELETE_ACTION = 'delete_message';

export function resolveModifier(value: unknown): ModifierKey {
  return value === 'alt' || value === 'control' || value === 'meta' ? value : 'shift';
}

export function isModifierHeld(event: ModifierEvent | undefined, key: ModifierKey): boolean {
  if (!event) return false;
  if (key === 'alt') return event.altKey;
  if (key === 'control') return event.ctrlKey;
  if (key === 'meta') return event.metaKey;
  return event.shiftKey;
}

export function isDeleteAction(action: ActionDescriptor | undefined): boolean {
  return action?.id === DELETE_ACTION || action?.['data-qa'] === DELETE_ACTION;
}

export function rollupTimestamps(rollup: Rollup | undefined): string[] {
  if (!rollup || typeof rollup !== 'object') return [];
  return Object.values(rollup)
    .flatMap((entry) => (Array.isArray(entry?.timestamps) ? entry.timestamps : []))
    .filter((timestamp): timestamp is string => typeof timestamp === 'string' && timestamp.length > 0)
    .toSorted();
}

export function isOwnMessage(message: unknown, currentUserId: string | undefined): boolean {
  return (
    typeof currentUserId === 'string' &&
    currentUserId.length > 0 &&
    !!message &&
    typeof message === 'object' &&
    (message as { user?: unknown }).user === currentUserId
  );
}
