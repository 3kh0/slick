import { app, BrowserWindow } from 'electron';

export const inBackground = () => process.env.SLICK_BACKGROUND === '1';

const mac = process.platform === 'darwin';
let appActive = false;
const userIsHere = () => (mac ? appActive : BrowserWindow.getFocusedWindow() !== null);

// showInactive() orders the window above every app on macOS; blur() there orders it to the back.
export function showBehind(window: BrowserWindow): void {
  window.showInactive();
  if (mac) window.blur();
}

export function keepInBackground(): void {
  for (const name of [
    'disable-renderer-backgrounding',
    'disable-backgrounding-occluded-windows',
    'disable-background-timer-throttling',
  ]) {
    app.commandLine.appendSwitch(name);
  }
  // Windows and Linux already refuse focus to apps the user isn't in, and need these calls for tray clicks.
  if (!mac) return;
  app.on('did-become-active', () => (appActive = true));
  app.on('did-resign-active', () => (appActive = false));

  const proto = BrowserWindow.prototype;
  const { show, showInactive, focus, moveTop, setFullScreen } = proto;
  proto.show = function (this: BrowserWindow) {
    if (appActive) show.call(this);
    else if (!this.isVisible()) showBehind(this);
  };
  proto.showInactive = function (this: BrowserWindow) {
    if (appActive) showInactive.call(this);
    else if (!this.isVisible()) {
      showInactive.call(this);
      this.blur();
    }
  };
  // Entering full screen switches the user to the window's new Space.
  proto.setFullScreen = function (this: BrowserWindow, flag: boolean) {
    if (appActive || !flag) setFullScreen.call(this, flag);
  };
  proto.focus = function (this: BrowserWindow) {
    if (appActive) focus.call(this);
  };
  proto.moveTop = function (this: BrowserWindow) {
    if (appActive) moveTop.call(this);
  };
  const appFocus = app.focus.bind(app);
  app.focus = (options?: Electron.FocusOptions) => {
    if (appActive) appFocus(options);
  };
  const appShow = app.show.bind(app);
  app.show = () => {
    if (appActive) appShow();
  };
  // webContents.focus() focuses its window too.
  app.on('web-contents-created', (_event, contents) => {
    const contentsFocus = contents.focus.bind(contents);
    contents.focus = () => {
      if (appActive) contentsFocus();
    };
  });
}

// A window built with show: true activates the app, so build it hidden and show it inactive.
export function backgroundWindowOptions<T extends { show?: boolean; fullscreen?: boolean; webPreferences?: object }>(
  options: T,
): { options: T; showInactive: boolean } {
  if (!inBackground()) return { options, showInactive: false };
  const showInactive = options.show !== false && !userIsHere();
  return {
    options: {
      ...options,
      ...(showInactive ? { show: false, ...(options.fullscreen ? { fullscreen: false } : {}) } : {}),
      webPreferences: { ...options.webPreferences, backgroundThrottling: false },
    },
    showInactive,
  };
}
