import type { PopupDetails } from '../shared/main.ts';

export const isSlickPopup = ({ url, frameName }: PopupDetails) =>
  url === 'about:blank' && frameName.startsWith('slick-');

export function popupOptions(
  details: PopupDetails,
  platform: NodeJS.Platform,
): Electron.BrowserWindowConstructorOptions {
  if (platform !== 'darwin' || !isSlickPopup(details)) return {};
  if (!/(?:^|,)\s*slick-titlebar\s*=\s*inline\s*(?:,|$)/i.test(details.features)) return {};
  return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } };
}

/** What main plugins add to one of Slick's popups; a throwing plugin is skipped. */
export function pluginPopupOptions(
  details: PopupDetails,
  plugins: { id: string; popup: (details: PopupDetails) => Electron.BrowserWindowConstructorOptions | void }[],
): Electron.BrowserWindowConstructorOptions {
  if (!isSlickPopup(details)) return {};
  let options: Electron.BrowserWindowConstructorOptions = {};
  for (const plugin of plugins) {
    try {
      const added: Electron.BrowserWindowConstructorOptions = { ...plugin.popup(details) };
      delete added.webPreferences;
      options = { ...options, ...added };
    } catch (error) {
      console.error(`[slick] ${plugin.id} popup hook failed:`, error);
    }
  }
  return options;
}
