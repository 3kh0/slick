import { actionComboFromEvent } from '../../shared/shortcut.ts';
import { Store } from '../store.ts';

export type ShortcutDefinition = {
  id: string;
  title: string;
  /** Shown beside the action in Preferences. */
  when?: string;
  defaults: () => string[];
};

export type RegisteredShortcut = ShortcutDefinition & { key: string; plugin: string };

export type ShortcutOverrides = Readonly<Record<string, unknown>>;

export type ShortcutHandle = {
  combos(): string[];
  matches(event: Parameters<typeof actionComboFromEvent>[0]): boolean;
};

export const registeredShortcuts = new Store<readonly RegisteredShortcut[]>([]);

/** The user's combos if they changed this one (an empty list turns it off), else the defaults. */
export function shortcutCombos(shortcut: RegisteredShortcut, overrides: ShortcutOverrides): string[] {
  const saved = overrides[shortcut.key];
  return Array.isArray(saved) ? saved.filter((combo) => typeof combo === 'string') : shortcut.defaults();
}

export function registerShortcut(
  plugin: string,
  definition: ShortcutDefinition,
  overrides: () => ShortcutOverrides,
): ShortcutHandle & { remove(): void } {
  const shortcut = { ...definition, plugin, key: `${plugin}/${definition.id}` };
  registeredShortcuts.update((all) => [...all.filter((other) => other.key !== shortcut.key), shortcut]);
  const combos = () => shortcutCombos(shortcut, overrides());
  return {
    combos,
    matches(event) {
      const pressed = actionComboFromEvent(event);
      return pressed !== null && combos().includes(pressed);
    },
    remove: () => registeredShortcuts.update((all) => all.filter((other) => other !== shortcut)),
  };
}
