// Config store -> plugin manager -> plugins, then hand back to Slack.

import plugins from 'slick:plugins';
import { raiseStyle, setStyle } from './api/css.ts';
import { rememberBootStyle } from './bootStyles.ts';
import type { SlickBridge } from './bridge.ts';
import { ConfigStore } from './configStore.ts';
import { installHot } from './hot.ts';
import { PluginManager, readUserPlugins, type StoredUserPlugins } from './pluginManager.ts';
import { addSettingsTab } from './settings.tsx';
import { installUpdateButton } from './updateButton.ts';
import { installTheme } from './theme.ts';
import { showWhatsNew } from './whatsNew.tsx';

export type Prepared = { config: Promise<ConfigStore>; userPlugins?: Promise<StoredUserPlugins> };

const styled = new WeakSet<ConfigStore>();
function installStyles(config: ConfigStore): void {
  if (styled.has(config)) return;
  styled.add(config);
  installTheme(config);
  const setUserCss = (css: string) => {
    setStyle(css, 'user');
    rememberBootStyle('user', css);
  };
  setUserCss(config.getUserCss());
  config.onUserCssChange(setUserCss);
}

/** The part of boot that doesn't need Slack's React, so desktop can run it while Slack is still loading. */
export function prepare(bridge: SlickBridge): Prepared {
  const load = async () => {
    const config = new ConfigStore(bridge);
    await config.init();
    if (document.head) installStyles(config);
    return config;
  };
  const prepared: Prepared = { config: load() };
  if (__SLICK_LOADER__ === 'electron' && !bridge.safeMode) prepared.userPlugins = readUserPlugins(bridge);
  // bootstrap() awaits these and reports a failure; until then it isn't unhandled.
  prepared.config.catch(() => {});
  prepared.userPlugins?.catch(() => {});
  return prepared;
}

export async function bootstrap(bridge: SlickBridge, prepared = prepare(bridge)): Promise<void> {
  installUpdateButton(bridge);
  const config = await prepared.config;
  installStyles(config);
  raiseStyle('theme');
  raiseStyle('user');

  const manager = new PluginManager(bridge, config);
  (globalThis as any).__slickPluginManager = manager;

  if (bridge.safeMode) {
    console.warn('[slick] safe mode: no plugins will be registered');
    manager.ready = true;
    await addSettingsTab(manager, config, bridge);
    return;
  }

  for (const [name, PluginClass] of Object.entries(plugins)) {
    if (!manager.register(PluginClass)) console.error(`[slick] could not register plugin: ${name}`);
  }

  await manager.loadUserPlugins(prepared.userPlugins);
  manager.adoptUserPlugins();
  if (__SLICK_LOADER__ === 'electron') installHot(bridge, manager);
  await manager.reconcile();
  manager.ready = true;
  await addSettingsTab(manager, config, bridge);
  manager.startAutoUpdate();
  void showWhatsNew(config, manager).catch((error) => console.error("[slick] what's new failed:", error));

  const all = manager.info();
  const running = all.filter((plugin) => plugin.running);
  console.log(
    `[slick] ${running.length}/${all.length} plugins running${
      running.length ? `: ${running.map((plugin) => plugin.id).join(', ')}` : ''
    }`,
  );
}
