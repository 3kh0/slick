export type HoldKey = 'shift' | 'alt' | 'control' | 'meta';
export type ModifierEvent = Pick<KeyboardEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
export type Mode = 'always' | 'hold' | 'hidden';
export type ButtonConfig = { id: string; mode: Mode; name?: string };
export type ToolbarConfig = { buttons: ButtonConfig[] };
export type Action = { id?: string; name?: unknown };

export const QUICK_REACTIONS = 'quick_reactions';
export const MORE_ACTIONS = 'more_actions';
export const PINNED = [QUICK_REACTIONS, MORE_ACTIONS];
export const THREAD_CONTAINERS = ['Thread', 'Threads'];
export const MODES: { value: Mode; label: string }[] = [
  { value: 'always', label: 'Always' },
  { value: 'hold', label: 'While holding' },
  { value: 'hidden', label: 'Hidden' },
];

export const CATALOG: { id: string; name: string }[] = [
  { id: QUICK_REACTIONS, name: 'Quick reactions' },
  { id: 'add_reaction', name: 'Add reaction' },
  { id: 'comment', name: 'Reply in thread' },
  { id: 'jump', name: 'Open in channel' },
  { id: 'share_message', name: 'Forward' },
  { id: 'later', name: 'Save for later' },
  { id: 'add_to_later_todos', name: 'Add to-do' },
  { id: 'add_to_list', name: 'Add to list' },
  { id: 'pin', name: 'Pin' },
  { id: MORE_ACTIONS, name: 'More actions' },
];

// in actionsForButtons but Slack renders no button for it
const NO_BUTTON = new Set(['open_in_a_child_window']);

export function resolveHoldKey(value: unknown): HoldKey {
  return value === 'alt' || value === 'control' || value === 'meta' ? value : 'shift';
}

export function isKeyHeld(event: ModifierEvent, key: HoldKey): boolean {
  if (key === 'alt') return event.altKey;
  if (key === 'control') return event.ctrlKey;
  if (key === 'meta') return event.metaKey;
  return event.shiftKey;
}

export function buttonName(button: ButtonConfig): string {
  return CATALOG.find((entry) => entry.id === button.id)?.name ?? button.name ?? button.id.replaceAll('_', ' ');
}

export function defaultConfig(): ToolbarConfig {
  return { buttons: CATALOG.map(({ id }) => ({ id, mode: 'hold' })) };
}

const isMode = (value: unknown): value is Mode => value === 'always' || value === 'hold' || value === 'hidden';

export function mergeConfig(stored: unknown): ToolbarConfig {
  const saved = (stored as Partial<ToolbarConfig> | undefined)?.buttons;
  if (!Array.isArray(saved)) return defaultConfig();
  const known = new Set(CATALOG.map((entry) => entry.id));
  const seen = new Set<string>();
  const buttons: ButtonConfig[] = [];
  for (const item of saved) {
    if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 160 || seen.has(item.id)) continue;
    if (!known.has(item.id) && typeof item.name !== 'string') continue;
    seen.add(item.id);
    buttons.push({
      id: item.id,
      mode: isMode(item.mode) ? item.mode : 'hold',
      ...(typeof item.name === 'string' && !known.has(item.id) ? { name: item.name.slice(0, 160) } : {}),
    });
  }
  for (const { id } of CATALOG) if (!seen.has(id)) buttons.push({ id, mode: 'hold' });
  return { buttons };
}

export function discoverButtons(config: ToolbarConfig, actions: Action[] | undefined): ToolbarConfig {
  const known = new Set(config.buttons.map((button) => button.id));
  const added: ButtonConfig[] = [];
  for (const action of actions ?? []) {
    const id = action?.id;
    if (!id || known.has(id) || NO_BUTTON.has(id)) continue;
    known.add(id);
    added.push({ id, mode: 'hold', name: typeof action.name === 'string' ? action.name.replace(/…$/, '') : id });
  }
  if (!added.length) return config;
  const more = config.buttons.findIndex((button) => button.id === MORE_ACTIONS);
  const buttons = [...config.buttons];
  buttons.splice(more < 0 ? buttons.length : more, 0, ...added);
  return { buttons };
}

export function planToolbar<A extends Action>(config: ToolbarConfig, actions: A[] | undefined, revealed: boolean) {
  const modes = new Map(config.buttons.map((button, index) => [button.id, { mode: button.mode, index }]));
  const shows = (id: string) => {
    const mode = modes.get(id)?.mode ?? 'hold';
    return mode === 'always' || (mode === 'hold' && revealed);
  };
  const kept = actions
    ?.map((action, index) => ({ action, index, at: modes.get(action.id ?? '')?.index ?? Infinity }))
    .filter(({ action }) => shows(action.id ?? ''))
    .toSorted((a, b) => a.at - b.at || a.index - b.index)
    .map(({ action }) => action);
  const quickReactions = shows(QUICK_REACTIONS);
  const more = shows(MORE_ACTIONS);
  return { actions: kept, quickReactions, more, empty: !kept?.length && !quickReactions && !more };
}
