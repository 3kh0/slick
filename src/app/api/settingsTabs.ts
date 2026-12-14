import { dispatchThunk } from '../slack/redux.ts';
import { Store } from '../store.ts';

export type SettingsTab = {
  id: string;
  label: string;
  icon?: string | React.ReactElement;
  render: () => React.ReactNode;
};

export const settingsTabs = new Store<readonly SettingsTab[]>([]);

/** The tab Preferences should switch to next time it renders. */
export const requestedTab = new Store<string | null>(null);

/** Opens Slack's Preferences on a Slick tab. Slack keeps its real Advanced route underneath. */
export async function openSettingsTab(id: string): Promise<boolean> {
  requestedTab.set(id);
  try {
    await dispatchThunk('openPrefsModal', { activeSection: 'advanced' });
    return true;
  } catch (error) {
    console.error('[slick] could not open Preferences:', error);
    requestedTab.set(null);
    return false;
  }
}

export function addSettingsTab(tab: SettingsTab): () => void {
  settingsTabs.update((tabs) => [...tabs.filter((existing) => existing.id !== tab.id), tab]);
  return () => settingsTabs.update((tabs) => tabs.filter((existing) => existing !== tab));
}

/** Custom React a plugin renders on its own detail page, keyed by plugin id. */
export type PluginPanel = () => React.ReactNode;

export const pluginPanels = new Store<Readonly<Record<string, PluginPanel>>>({});

export function setPluginPanel(id: string, render: PluginPanel): () => void {
  pluginPanels.update((panels) => ({ ...panels, [id]: render }));
  return () =>
    pluginPanels.update((panels) => {
      if (panels[id] !== render) return panels;
      const next = { ...panels };
      delete next[id];
      return next;
    });
}
