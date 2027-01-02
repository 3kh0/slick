// Settings and user stylesheet, synced with the main process. Plugins only
// ever see settings coerced against their schema.

import { type PluginSettings, resolveSettings, type SettingsSchema } from '../shared/settings.ts';
import type { SlickBridge } from './bridge.ts';
import { RENAMED_THEMES, importedThemes, isThemeJson, type ThemeJson } from '../shared/themes.ts';
import {
  appWideReason,
  defaultWorkspaces,
  resolvedWorkspaceSelection,
  workspaceAllowed,
  workspaceSelection,
  type PluginWorkspaces,
} from '../shared/pluginWorkspaces.ts';
import { currentWorkspaceId } from './workspaces.ts';

export type StoredConfig = {
  /** Global kill switch; false means Slick loads but does nothing. */
  enabled?: boolean;
  theme?: string;
  importedThemes?: Record<string, ThemeJson>;
  plugins?: Record<string, Record<string, unknown>>;
  pluginWorkspaces?: PluginWorkspaces;
  lastSeenBuild?: number;
  whatsNewPopup?: boolean;
  /** Changed shortcuts by `Plugin/id`; an empty list turns one off. */
  shortcuts?: Record<string, string[]>;
};

type SchemaEntry = { schema: SettingsSchema; defaultEnabled: boolean };

export class ConfigStore {
  private stored: StoredConfig = {};
  private storedIsValid = true;
  private settingsGeneration = 0;
  private schemas = new Map<string, SchemaEntry>();
  private resolved = new Map<string, PluginSettings>();
  private userCss = '';

  private configListeners = new Set<() => void>();
  private cssListeners = new Set<(css: string) => void>();

  private bridge: SlickBridge;

  constructor(bridge: SlickBridge) {
    this.bridge = bridge;
  }

  async init() {
    const [settings, userCss] = await Promise.all([
      this.bridge.readSettings().catch(() => '{}'),
      this.bridge.readUserCss().catch(() => ''),
    ]);
    const initial = this.parse(settings);
    this.stored = initial.config;
    this.storedIsValid = initial.valid;
    this.userCss = userCss;

    this.bridge.onSettingsChange((text) => {
      const next = this.parse(text);
      if (!next.valid) return;
      // the watcher also echoes our own writes, which must not discard one in flight
      if (JSON.stringify(next.config) !== JSON.stringify(this.stored)) this.settingsGeneration++;
      this.acceptSettings(next.config, !this.bridge.compareAndSwapSettings);
    });

    this.bridge.onUserCssChange((css) => {
      this.userCss = css;
      for (const notify of this.cssListeners) {
        try {
          notify(css);
        } catch (error) {
          console.error('[slick] user css listener threw:', error);
        }
      }
    });
  }

  private acceptSettings(config: StoredConfig, notifyUnchanged = false) {
    const changed = !this.storedIsValid || JSON.stringify(config) !== JSON.stringify(this.stored);
    this.stored = config;
    this.storedIsValid = true;
    if (!changed && !notifyUnchanged) return;
    this.resolved.clear();
    for (const notify of this.configListeners) {
      try {
        notify();
      } catch (error) {
        console.error('[slick] config listener threw:', error);
      }
    }
  }

  private parse(text: string): { config: StoredConfig; valid: boolean } {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? { config: parsed, valid: true }
        : { config: {}, valid: false };
    } catch {
      // Don't persist defaults over a file that may still be recoverable.
      console.error('[slick] settings file is not valid JSON; changes will not be saved');
      return { config: {}, valid: false };
    }
  }

  registerSchema(id: string, schema: SettingsSchema, defaultEnabled: boolean) {
    this.schemas.set(id, { schema, defaultEnabled });
    this.resolved.delete(id);
  }

  get globallyEnabled(): boolean {
    return this.stored.enabled !== false;
  }

  get lastSeenBuild(): number | undefined {
    const build = this.stored.lastSeenBuild;
    return typeof build === 'number' && Number.isInteger(build) ? build : undefined;
  }

  get whatsNewPopup(): boolean {
    return this.stored.whatsNewPopup !== false;
  }

  get theme(): string {
    const theme = typeof this.stored.theme === 'string' ? this.stored.theme : '';
    return RENAMED_THEMES[theme] ?? theme;
  }

  getUserCss(): string {
    return this.userCss;
  }

  get importedThemes(): Record<string, ThemeJson> {
    return importedThemes(this.stored.importedThemes);
  }

  importTheme(id: string, theme: ThemeJson) {
    if (!id.startsWith('imported:') || !isThemeJson(theme)) return Promise.resolve(false);
    return this.update((config) => {
      config.importedThemes = { ...importedThemes(config.importedThemes), [id]: theme };
      config.theme = id;
    });
  }

  removeTheme(id: string) {
    return this.update((config) => {
      config.importedThemes = importedThemes(config.importedThemes);
      delete config.importedThemes[id];
      if (config.theme === id) config.theme = '';
    });
  }

  settingsFor(id: string): PluginSettings {
    const cached = this.resolved.get(id);
    if (cached) return cached;

    const entry = this.schemas.get(id);
    if (!entry) return { enabled: false };

    const settings = resolveSettings(entry.schema, entry.defaultEnabled, this.stored.plugins?.[id]);
    this.resolved.set(id, settings);
    return settings;
  }

  workspacesFor(id: string): string[] | null {
    return resolvedWorkspaceSelection(id, this.stored.pluginWorkspaces?.[id]);
  }

  isAllowedInWorkspace(id: string, workspaceId = currentWorkspaceId()): boolean {
    return !!appWideReason(id) || workspaceAllowed(this.workspacesFor(id), workspaceId);
  }

  isActive(id: string): boolean {
    return this.globallyEnabled && this.settingsFor(id).enabled === true && this.isAllowedInWorkspace(id);
  }

  onConfigChange(cb: () => void): () => void {
    this.configListeners.add(cb);
    return () => void this.configListeners.delete(cb);
  }

  onUserCssChange(cb: (css: string) => void): () => void {
    this.cssListeners.add(cb);
    return () => void this.cssListeners.delete(cb);
  }

  private updateTail: Promise<unknown> = Promise.resolve();

  async update(mutate: (config: StoredConfig) => void): Promise<boolean> {
    if (this.bridge.compareAndSwapSettings) {
      const run = this.updateTail
        .then(async () => {
          // Read on every attempt: multiple tabs and the options UI share storage.
          for (let attempt = 0; attempt < 8; attempt++) {
            const prior = await this.bridge.readSettings();
            const parsed = this.parse(prior);
            if (!parsed.valid) return false;
            mutate(parsed.config);
            const text = JSON.stringify(parsed.config, null, 2);
            if (await this.bridge.compareAndSwapSettings!(prior, text)) {
              // Notifications received while the refresh is in flight supersede
              // its snapshot. Never replace them with an older read response.
              const generation = this.settingsGeneration;
              try {
                const latest = this.parse(await this.bridge.readSettings());
                if (latest.valid && generation === this.settingsGeneration) this.acceptSettings(latest.config);
              } catch {
                /* The CAS already committed; a failed refresh is not a failed write. */
              }
              return true;
            }
          }
          return false;
        })
        .catch(() => false);
      this.updateTail = run;
      return run;
    }
    const run = this.updateTail
      .then(async () => {
        if (!this.storedIsValid) {
          console.error('[slick] refusing to overwrite an unreadable settings file');
          return false;
        }
        const next: StoredConfig = structuredClone(this.stored);
        mutate(next);
        const generation = this.settingsGeneration;
        if (!(await this.bridge.writeSettings(JSON.stringify(next, null, 2)))) return false;
        if (generation === this.settingsGeneration) this.acceptSettings(next);
        return true;
      })
      .catch(() => false);
    this.updateTail = run;
    return run;
  }

  setGloballyEnabled(enabled: boolean) {
    return this.update((config) => {
      config.enabled = enabled;
    });
  }

  setPluginSetting(id: string, key: string, value: unknown) {
    return this.update((config) => {
      config.plugins ??= {};
      config.plugins[id] = { ...config.plugins[id], [key]: value };
    });
  }

  setPluginEnabled(id: string, enabled: boolean) {
    return this.setPluginSetting(id, 'enabled', enabled);
  }

  setPluginWorkspaces(id: string, workspaces: string[] | null) {
    if (appWideReason(id)) return Promise.resolve(false);
    return this.update((config) => {
      config.pluginWorkspaces = { ...config.pluginWorkspaces };
      if (workspaces === null && defaultWorkspaces(id) === null) delete config.pluginWorkspaces[id];
      else config.pluginWorkspaces[id] = workspaceSelection(workspaces);
    });
  }

  setPluginWorkspace(id: string, workspaceId: string, included: boolean) {
    if (appWideReason(id)) return Promise.resolve(false);
    return this.update((config) => {
      const selected = resolvedWorkspaceSelection(id, config.pluginWorkspaces?.[id]) ?? [];
      config.pluginWorkspaces = {
        ...config.pluginWorkspaces,
        [id]: workspaceSelection(
          included ? [...selected, workspaceId] : selected.filter((selectedId) => selectedId !== workspaceId),
        ),
      };
    });
  }

  get shortcutOverrides(): Readonly<Record<string, string[]>> {
    return this.stored.shortcuts ?? {};
  }

  setShortcut(key: string, combos: string[] | null) {
    return this.update((config) => {
      config.shortcuts = { ...config.shortcuts };
      if (combos) config.shortcuts[key] = combos;
      else delete config.shortcuts[key];
    });
  }

  resetShortcuts() {
    return this.update((config) => {
      delete config.shortcuts;
    });
  }

  setWhatsNewPopup(enabled: boolean) {
    return this.update((config) => {
      config.whatsNewPopup = enabled;
    });
  }

  setTheme(theme: string) {
    return this.update((config) => {
      config.theme = theme;
    });
  }
}
