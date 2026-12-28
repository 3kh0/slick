export type HoldKey = 'shift' | 'alt' | 'control' | 'meta';
export type ModifierEvent = Pick<KeyboardEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
export type Mode = 'always' | 'hold' | 'hidden';
export type ButtonConfig = { id: string; mode: Mode; name?: string; icon?: string };
export type ToolbarConfig = { buttons: ButtonConfig[] };
export type Action = { id?: string; name?: unknown; icon?: unknown };

export const QUICK_REACTIONS = 'quick_reactions';
export const MORE_ACTIONS = 'more_actions';
export const THREAD_CONTAINERS = ['Thread', 'Threads'];

// Slack always renders these first and last, outside actionsForButtons
const PINNED: Record<string, { name: string; icon: string }> = {
  [QUICK_REACTIONS]: { name: 'Quick reactions', icon: 'emoji' },
  [MORE_ACTIONS]: { name: 'More actions', icon: 'ellipsis-vertical-filled' },
};

// in actionsForButtons but Slack renders no button for it
const NO_BUTTON = new Set(['open_in_a_child_window']);

export const isPinned = (id: string) => id in PINNED;

export function resolveHoldKey(value: unknown): HoldKey {
  return value === 'alt' || value === 'control' || value === 'meta' ? value : 'shift';
}

export function keyLabel(
  key: HoldKey,
  mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent),
): string {
  if (key === 'alt') return mac ? 'Option' : 'Alt';
  if (key === 'meta') return mac ? 'Cmd' : 'Meta';
  return key === 'control' ? 'Ctrl' : 'Shift';
}

export function isKeyHeld(event: ModifierEvent, key: HoldKey): boolean {
  if (key === 'alt') return event.altKey;
  if (key === 'control') return event.ctrlKey;
  if (key === 'meta') return event.metaKey;
  return event.shiftKey;
}

export function buttonName(button: ButtonConfig): string {
  return PINNED[button.id]?.name ?? button.name ?? button.id.replaceAll('_', ' ');
}

export function buttonIcon(button: ButtonConfig): string | undefined {
  return PINNED[button.id]?.icon ?? button.icon;
}

export function defaultConfig(): ToolbarConfig {
  return {
    buttons: [
      { id: QUICK_REACTIONS, mode: 'hold' },
      { id: MORE_ACTIONS, mode: 'hold' },
    ],
  };
}

const isMode = (value: unknown): value is Mode => value === 'always' || value === 'hold' || value === 'hidden';
const text = (value: unknown) => (typeof value === 'string' && value ? value.slice(0, 160) : undefined);

export function mergeConfig(stored: unknown): ToolbarConfig {
  const saved = (stored as Partial<ToolbarConfig> | undefined)?.buttons;
  if (!Array.isArray(saved)) return defaultConfig();
  const seen = new Set<string>();
  const buttons: ButtonConfig[] = [];
  for (const item of saved) {
    const id = text(item?.id);
    if (!id || seen.has(id) || (!isPinned(id) && !text(item.name))) continue;
    seen.add(id);
    const mode = isMode(item.mode) ? item.mode : 'hold';
    if (isPinned(id)) buttons.push({ id, mode });
    else buttons.push({ id, mode, name: text(item.name), ...(text(item.icon) ? { icon: text(item.icon) } : {}) });
  }
  if (!seen.has(QUICK_REACTIONS)) buttons.unshift({ id: QUICK_REACTIONS, mode: 'hold' });
  if (!seen.has(MORE_ACTIONS)) buttons.push({ id: MORE_ACTIONS, mode: 'hold' });
  return { buttons };
}

function iconName(icon: unknown): string | undefined {
  if (typeof icon === 'string') return icon;
  return text((icon as { props?: { name?: unknown } } | null)?.props?.name);
}

export function discoverButtons(config: ToolbarConfig, actions: Action[] | undefined): ToolbarConfig {
  let buttons: ButtonConfig[] | null = null;
  let anchor = config.buttons.findIndex((button) => button.id === QUICK_REACTIONS);
  for (const action of actions ?? []) {
    const id = action?.id;
    if (!id || NO_BUTTON.has(id) || isPinned(id)) continue;
    const list = buttons ?? config.buttons;
    const known = list.findIndex((button) => button.id === id);
    if (known >= 0) {
      anchor = known;
      continue;
    }
    buttons ??= [...config.buttons];
    const name = typeof action.name === 'string' ? action.name.replace(/…$/, '') : id.replaceAll('_', ' ');
    const icon = iconName(action.icon);
    // Thread replies have no Reply in thread, so a plugin button found there mustn't jump ahead of it.
    if (id.startsWith('slick_') && list[anchor + 1]?.id === 'comment' && !actions!.some((a) => a.id === 'comment'))
      anchor++;
    buttons.splice(++anchor, 0, { id, mode: 'hold', name, ...(icon ? { icon } : {}) });
  }
  return buttons ? { buttons } : config;
}

/** Every button back to While holding, in Slack's order where a recent toolbar shows it. */
export function resetConfig(current: ToolbarConfig, recent: Iterable<Action[]>): ToolbarConfig {
  let next = defaultConfig();
  for (const actions of recent) next = discoverButtons(next, actions);
  const known = new Set(next.buttons.map((button) => button.id));
  const rest = current.buttons
    .filter((button) => !known.has(button.id))
    .map((button): ButtonConfig => ({ ...button, mode: 'hold' }));
  return { buttons: [...next.buttons.slice(0, -1), ...rest, next.buttons.at(-1)!] };
}

/** Move a button into the toolbar row at `index` (among reorderable shown buttons), or change only its mode. */
export function placeButton(config: ToolbarConfig, id: string, mode: Mode, index?: number): ToolbarConfig {
  const current = config.buttons.find((button) => button.id === id);
  if (!current) return config;
  const moved = { ...current, mode };
  if (index === undefined || mode === 'hidden' || isPinned(id))
    return { buttons: config.buttons.map((button) => (button.id === id ? moved : button)) };
  const rest = config.buttons.filter((button) => button.id !== id);
  const row = rest.filter((button) => button.mode !== 'hidden' && !isPinned(button.id));
  const before = row[index];
  const at = before
    ? rest.indexOf(before)
    : row.length
      ? rest.indexOf(row.at(-1)!) + 1
      : rest.findIndex((button) => button.id === MORE_ACTIONS);
  rest.splice(at < 0 ? rest.length : at, 0, moved);
  return { buttons: rest };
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
