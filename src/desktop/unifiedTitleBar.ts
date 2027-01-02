// Linux: a frameless main window with Slack's Windows-style title bar, after taut's approach.

import type { StoredSettings } from './settingsFile.ts';

export const FRAMELESS_ARG = '--slick-frameless';

export function frameOptions(
  options: Electron.BrowserWindowConstructorOptions,
  platform: NodeJS.Platform,
  stored: StoredSettings | null,
): Electron.BrowserWindowConstructorOptions {
  const args = options.webPreferences?.additionalArguments ?? [];
  if (platform !== 'linux' || !args.includes('--window-type=main')) return options;
  // On by default: only a saved off switch, or unreadable settings, keeps the system frame.
  if (!stored || stored.enabled === false || stored.plugins?.UnifiedTitleBar?.enabled === false) return options;
  return {
    ...options,
    frame: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', height: 33 },
    webPreferences: { ...options.webPreferences, additionalArguments: [...args, FRAMELESS_ARG] },
  };
}

export function installTitleBar(ipcRenderer: Electron.IpcRenderer, webFrame: Electron.WebFrame): void {
  if (!process.argv.includes(FRAMELESS_ARG)) return;
  // Slack draws its Windows title bar behind the window-chrome debug feature.
  const sendSync = ipcRenderer.sendSync.bind(ipcRenderer);
  ipcRenderer.sendSync = (channel: string, ...args: unknown[]) => {
    const result = sendSync(channel, ...args);
    if (channel !== 'SLACK_GET_REDUX_STATE' || !result?.settings) return result;
    const withFlag = (layer: { debugFeatures?: string[] } = {}) => ({
      ...layer,
      debugFeatures: [...(layer.debugFeatures ?? []), 'window-chrome'],
    });
    // Slack rebuilds settings from its layers on every update, so slackDefaults needs the flag too.
    return {
      ...result,
      settings: { ...withFlag(result.settings), slackDefaults: withFlag(result.settings.slackDefaults) },
    };
  };

  // Keep the top nav clear of the window controls, which GTK can put on either side.
  webFrame.insertCSS(`
    .p-ia4_top_nav__native_ui_spacer { margin-left: max(0px, env(titlebar-area-x, 0px) - 18px) !important; }
    .p-ia4_top_nav__right_container { margin-right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)) !important; }
  `);

  // Slack's preload, which runs after ours, provides window.desktop.
  window.addEventListener('DOMContentLoaded', () => void syncWindowControls(webFrame), { once: true });
}

/** Colour the window controls and match the top nav's height, as Slack does on Windows. */
async function syncWindowControls(webFrame: Electron.WebFrame): Promise<void> {
  const desktop = (window as any).desktop;
  const store = desktop?.windowChrome?.getStore();
  const id: number | undefined = await desktop?.window?.getWindowId();
  if (!store || id === undefined) return;
  let applied = '';
  const sync = () => {
    const symbolColor: string | undefined = store.getState().titleBar?.textColor;
    const nav = document.querySelector('.p-ia4_top_nav');
    const height = nav && Math.round(nav.getBoundingClientRect().height * webFrame.getZoomFactor()) - 1;
    const options = { ...(symbolColor && { symbolColor }), ...(height && height > 0 && { height }) };
    const key = JSON.stringify(options);
    if (key === '{}' || key === applied) return;
    applied = key;
    desktop.window.setTitleBarOverlay(id, options);
  };
  store.subscribe(sync);
  // Zooming resizes the viewport.
  window.visualViewport?.addEventListener('resize', sync);
  sync();
}
