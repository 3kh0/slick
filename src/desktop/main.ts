// Boot order: stage Slack update -> find Slack -> preflight -> patch electron
// (patch.ts) -> require Slack's asar.

import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, protocol, shell } from 'electron';
import { broadcast, setupBridge, setupDiagnosticsBridge, setupUpdaterBridge } from './bridge.js';
import { mainPlugins, pluginMeta } from './mainPlugins.generated.js';
import {
  bootMainPlugins,
  readyMainPlugins,
  registerMainPlugins,
  setupPluginRpc,
  updateSettings,
  windowCreated,
  interceptAccountSignIn,
  popupOptionsFromPlugins,
  accountNavigation,
} from './pluginHost.js';
import { watchHotUpdates } from './hot.js';
import { applyAppIcon, applyWindowIcon, defaultAppIcon } from './appIcon.js';
import { devLabel, labelWindow } from './devLabel.ts';
import { refreshInstalledIcons } from './iconRefresh.js';
import { readStoredSettings, watchSettings } from './settingsFile.js';
import { applyPatches, setMenuHandlers } from './patch.js';
import { inBackground, keepInBackground } from './background.ts';
import {
  findSlackAsar,
  macSlackApp,
  slackDownloadUrl,
  slackElectronVersion,
  slackInstallKind,
  slackVersion,
} from './slackFinder.js';
import { privilegedSchemes, setupSession } from './session.js';
import { createSlackUpdater } from './slackUpdater.js';
import { createUpdater, RELEASES_URL } from './updater.js';
import { prepareLinuxArm64Natives, prepareWindowsNatives } from './windowsNatives.js';
import { downloadLinuxArm64Slack } from './linuxArm64Slack.js';
import { createCookieLogin } from './windows/cookieLogin.js';
import { loginWithCookies } from './cookieLogin.js';
import { allowMediaKeys } from './mediaKeys.js';
import { focusClientWindow, openSettings } from './openSettings.js';
import { configDir } from './paths.js';
import { markCodeHealthy, readShell } from './codeBoot.ts';
import { pruneCode } from './codePack.ts';
import { clearStaleProfileLock } from './profileLock.ts';

const cjsRequire = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const pendingOpenUrls: string[] = [];
let replayingOpenUrl = false;
const replayPendingOpenUrls = () => {
  if (replayingOpenUrl || pendingOpenUrls.length === 0) return;
  replayingOpenUrl = true;
  try {
    while (pendingOpenUrls.length > 0) {
      app.emit('open-url', { preventDefault() {} } as Electron.Event, pendingOpenUrls.shift() as string);
    }
  } finally {
    replayingOpenUrl = false;
  }
};
const focusExistingWindow = () => void focusClientWindow(BrowserWindow.getAllWindows());
const captureOpenUrl = (event: Electron.Event, url: string) => {
  event?.preventDefault?.();
  if (replayingOpenUrl) return;
  if (app.listeners('open-url').some((listener) => listener !== captureOpenUrl && listener !== focusExistingWindow))
    return;
  pendingOpenUrls.push(url);
};
app.on('open-url', captureOpenUrl);
const originalOn = app.on.bind(app);
app.on = function (event, listener) {
  const result = (originalOn as (...args: unknown[]) => unknown).call(app, event, listener);
  if (event === 'open-url') process.nextTick(replayPendingOpenUrls);
  return result;
} as typeof app.on;
app.on('second-instance', focusExistingWindow);
app.on('open-url', focusExistingWindow);
// The lock lives in userData, which defaults to the installed app's even for an override profile.
if (process.env.SLICK_HANDOFF_PROFILE) app.setPath('userData', configDir());
clearStaleProfileLock(app.getPath('userData'));
if (!app.requestSingleInstanceLock()) {
  console.error(`[slick] another Slick is already running with ${app.getPath('userData')}; exiting`);
  app.quit();
  app.exit(0);
}

// patch.ts spoofs process.resourcesPath to Slack's; keep ours first.
const slickResourcesPath = process.env.SLICK_RESOURCES_PATH || process.resourcesPath;

protocol.registerSchemesAsPrivileged(privilegedSchemes());

const version = typeof __SLICK_VERSION__ === 'string' ? __SLICK_VERSION__ : 'dev';
const build = typeof __SLICK_BUILD__ === 'number' ? __SLICK_BUILD__ : 0;
// Set by boot.ts when this main.js came from a code-only update.
const codeBuild = Number(process.env.SLICK_CODE_BUILD) || 0;

// Before findSlackAsar: this can replace the bundle it resolves. Uses the pinned
// Slack, not always /Applications.
const slackUpdater = createSlackUpdater({ version, slackApp: macSlackApp() });
slackUpdater.applyStagedIfAny();

const slackAsar = findSlackAsar();

if (!slackAsar && process.platform === 'linux' && process.arch === 'arm64' && !process.env.SLICK_SLACK_RESOURCES) {
  app.whenReady().then(async () => {
    try {
      await downloadLinuxArm64Slack();
      app.relaunch();
      app.exit(0);
    } catch (error) {
      console.error('[slick] could not download Slack:', error);
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'Slick',
        message: 'Slack could not be downloaded',
        detail: `Check your connection and restart Slick to retry. ${String(error)}`,
        buttons: ['Quit'],
      });
      app.exit(1);
    }
  });
} else if (!slackAsar) {
  app.whenReady().then(() => {
    dialog.showMessageBoxSync({
      type: 'error',
      title: 'Slick',
      message: 'Slack is not installed',
      detail:
        'Slick runs the official Slack app’s own code, so Slack has to be installed first. ' +
        (process.platform === 'linux'
          ? process.arch === 'arm64'
            ? 'Slick downloads Slack automatically on arm64. Check SLICK_SLACK_RESOURCES if you set it, or restart Slick to retry.'
            : 'Install the official Slack desktop app from https://slack.com/downloads/linux (or your distro’s Slack package, Flatpak or Snap), then open Slick again. Slick looks in /usr/lib/slack, /opt/Slack and your Flatpak and Snap installs.'
          : 'Install Slack, then open Slick again.'),
      buttons: ['Quit'],
    });
    app.exit(1);
  });
} else {
  setupDiagnosticsBridge(() => ({
    version: slackVersion(slackAsar),
    electron: slackElectronVersion(slackAsar),
    installKind: slackInstallKind(slackAsar),
  }));
  startSlack(slackAsar);
}

/** Slack's native modules only load under a matching Electron major. */
function electronMajorMismatch(slackElectron: string): { ours: number; theirs: number } | null {
  if (process.env.SLICK_SKIP_PREFLIGHT === '1') return null;

  const ours = Number.parseInt(process.versions.electron, 10) || 0;
  const theirs = Number.parseInt(slackElectron, 10) || 0;
  if (!ours || !theirs || ours === theirs) return null;
  return { ours, theirs };
}

function slackDiagnostics(asar: string, slackElectron = slackElectronVersion(asar)): string {
  const kind = {
    override: 'SLICK_SLACK_RESOURCES',
    pinned: 'pinned path',
    msix: 'MSIX',
    standalone: 'standalone',
    flatpak: 'flatpak',
    snap: 'snap',
    '': '',
  }[slackInstallKind(asar)];
  return [
    `Slick ${version} (build ${build}), Electron ${process.versions.electron}`,
    `Slack ${slackVersion(asar) || 'unknown'}, Electron ${slackElectron || 'unknown'}${kind ? ` (${kind})` : ''}`,
    `${process.platform} ${process.arch} ${os.release()}`,
    asar,
  ].join('\n');
}

/**
 * Decided before Slack is required: a mismatched bundle can crash the process in
 * the native module loader first. The dialog only works after app-ready, so ask
 * then, and relaunch with the preflight off to go ahead.
 */
function askLaunchAnyway(asar: string, slackElectron: string, mismatch: { ours: number; theirs: number }) {
  const slackIsOlder = mismatch.theirs < mismatch.ours;
  const advice = slackIsOlder
    ? slackInstallKind(asar) === 'msix'
      ? 'Download and install the latest Slack MSIX from slack.com, or update it in the Microsoft Store if you installed it there. Then open Slick again.'
      : 'Update Slack to the latest version, then open Slick again.'
    : 'Update Slick, then open it again.';
  const diagnostics = slackDiagnostics(asar, slackElectron);
  const summary = `Slick is on Electron ${mismatch.ours}, the installed Slack is on ${mismatch.theirs}.`;
  console.error(`[slick] ${summary}\n${diagnostics}`);
  app.whenReady().then(() => {
    const buttons = ['Quit', slackIsOlder ? 'Update Slack' : 'Update Slick', 'Launch Anyway', 'Copy Details'];
    for (;;) {
      const choice = dialog.showMessageBoxSync({
        type: 'warning',
        title: 'Slick',
        message: 'Slick and Slack expect different Electron versions',
        detail: `${summary} Running them together usually fails. ${advice}\n\n${diagnostics}`,
        buttons,
        defaultId: 1,
        cancelId: 0,
      });
      if (choice === 3) {
        clipboard.writeText(`${summary}\n${diagnostics}`);
        continue;
      }
      if (choice === 2) {
        process.env.SLICK_SKIP_PREFLIGHT = '1';
        app.relaunch();
        app.exit(0);
        return;
      }
      if (choice === 1) {
        void shell.openExternal(slackIsOlder ? slackDownloadUrl() : RELEASES_URL).finally(() => app.exit(0));
        return;
      }
      app.exit(1);
      return;
    }
  });
}

function startSlack(asar: string) {
  const slackElectron = slackElectronVersion(asar);
  const mismatch = electronMajorMismatch(slackElectron);
  if (mismatch) {
    askLaunchAnyway(asar, slackElectron, mismatch);
    return;
  }

  if (process.platform === 'linux' && process.arch === 'arm64') {
    prepareLinuxArm64Natives(asar, slickResourcesPath);
  }
  if (process.platform === 'win32') {
    try {
      if (prepareWindowsNatives(asar)) console.log('[slick] mirrored Slack native modules');
    } catch (error) {
      // Slack's own require() reports the failure that matters, if any.
      console.error('[slick] could not mirror Slack native modules:', error);
    }
  }

  // Before app-ready: privileged schemes and switches must register that early.
  registerMainPlugins(mainPlugins, pluginMeta);
  // Null means the file didn't parse: keep defaults rather than obey a damaged file.
  const stored = readStoredSettings();
  if (stored) updateSettings(stored);
  bootMainPlugins();

  // Packaged builds carry the icon in the bundle, exe or .desktop entry; a bare Electron binary shows Electron's.
  if (!app.isPackaged) app.on('browser-window-created', (_event, window) => applyWindowIcon(window, defaultAppIcon()));
  const label = devLabel(app.isPackaged);
  const onWindow = (window: Electron.BrowserWindow) => {
    if (label) labelWindow(window, label, process.platform);
    windowCreated(window);
  };
  if (inBackground()) keepInBackground();
  applyPatches(asar, slickResourcesPath, onWindow, interceptAccountSignIn, popupOptionsFromPlugins);
  setupBridge();
  setupPluginRpc();

  // patch.ts no-ops Slack's autoUpdater, so Slick updates both itself and Slack.
  const updater = createUpdater({ version, build, resources: slickResourcesPath });
  setupUpdaterBridge(updater);
  const cookieLogin = createCookieLogin(path.join(__dirname, 'cookieLoginPreload.js'), (target, value) =>
    loginWithCookies(target, value, accountNavigation.navigate),
  );
  setMenuHandlers({
    openSettings: () => {
      if (!openSettings(BrowserWindow.getAllWindows(), BrowserWindow.getFocusedWindow())) {
        dialog.showMessageBoxSync({
          type: 'info',
          title: 'Slick Settings',
          message: 'Sign in to a Slack workspace before opening Slick settings.',
        });
      }
    },
    checkForUpdates: () => void updater.manualCheckForUpdates(),
    cookieLogin: () => cookieLogin.open(),
  });
  updater.scheduleUpdateChecks();
  slackUpdater.scheduleChecks();
  if (codeBuild) {
    app.once('browser-window-created', (_event, win) => {
      win.webContents.once('did-finish-load', () => markCodeHealthy(codeBuild));
    });
  }

  app.whenReady().then(async () => {
    setupSession(
      codeBuild ? [__dirname, slickResourcesPath] : [slickResourcesPath, __dirname],
      path.join(__dirname, 'preload.js'),
    );
    try {
      pruneCode(readShell(slickResourcesPath));
    } catch (error) {
      console.error('[slick] could not clean up installed code:', error);
    }
    if (process.env.SLICK_HOT) watchHotUpdates(path.join(__dirname, 'hot'));
    void refreshInstalledIcons(slickResourcesPath, app.isPackaged);
    if (!app.isPackaged) applyAppIcon(defaultAppIcon());
    await readyMainPlugins();
    watchSettings((text, settings) => {
      updateSettings(settings);
      broadcast('slick:settings-changed', text);
    });
  });

  process.on('uncaughtException', (error) => console.error('[slick] uncaught exception:', error));
  process.on('unhandledRejection', (reason) => console.error('[slick] unhandled rejection:', reason));

  console.log(
    `[slick] ${version} (Electron ${process.versions.electron}) loading Slack ${slackVersion(asar) || '?'} (Electron ${slackElectron || '?'}) from ${asar}`,
  );

  try {
    cjsRequire(asar);
    allowMediaKeys(app.commandLine);
  } catch (error) {
    console.error('[slick] failed to load Slack:', error);
    app.whenReady().then(() => {
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'Slick',
        message: 'Failed to load Slack',
        detail: `${String(error)}\n\n${slackDiagnostics(asar, slackElectron)}`,
        buttons: ['Quit'],
      });
      app.exit(1);
    });
  }
}
