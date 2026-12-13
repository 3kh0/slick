// Config store -> plugin manager -> plugins, then hand back to Slack.

import plugins from 'slick:plugins';
import { setStyle } from './api/css.ts';
import type { SlickBridge } from './bridge.ts';
import { ConfigStore } from './configStore.ts';
import { installHot } from './hot.ts';
import { PluginManager } from './pluginManager.ts';
import { addSettingsTab } from './settings.tsx';
import { installUpdateButton } from './updateButton.ts';
import { installTheme } from './theme.ts';
import { showWhatsNew } from './whatsNew.tsx';

export async function bootstrap(bridge: SlickBridge): Promise<void> {
  installUpdateButton(bridge);
  const config = new ConfigStore(bridge);
  await config.init();

  installTheme(config);
  const initialUserCss = config.getUserCss();
  if (initialUserCss) setStyle(initialUserCss, 'user');
  config.onUserCssChange((css) => setStyle(css || null, 'user'));

  const manager = new PluginManager(bridge, config);
  (globalThis as any).__slickPluginManager = manager;

  if (bridge.safeMode) {
    console.warn('[slick] safe mode: no plugins will be registered');
    await addSettingsTab(manager, config, bridge);
    return;
  }

  for (const [name, PluginClass] of Object.entries(plugins)) {
    if (!manager.register(PluginClass)) console.error(`[slick] could not register plugin: ${name}`);
  }

  await manager.loadUserPlugins();
  manager.adoptUserPlugins();
  if (__SLICK_LOADER__ === 'electron') installHot(bridge, manager);
  await manager.reconcile();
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
