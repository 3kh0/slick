// Boot order: stage Slack update -> find Slack -> preflight -> patch electron
// (patch.ts) -> require Slack's asar.

import fs from 'node:fs';
import { createRequire, flushCompileCache } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, protocol, session, shell } from 'electron';
import { broadcast, setBootSettingsCache, setupBridge, setupDiagnosticsBridge, setupUpdaterBridge } from './bridge.js';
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
import { devLabel, labelWindow } from './devLabel.ts';
import { readBootSettings, readStoredSettings, watchSettings } from './settingsFile.js';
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
import type { SlackUpdater } from './slackUpdater.js';
import type { Updater } from './updater.js';
import { allowMediaKeys } from './mediaKeys.js';
import { warmCache } from './warmCache.ts';
import { focusClientWindow, openSettings } from './openSettings.js';
import { configDir, settingsDir } from './paths.js';
import { markCodeHealthy, readShell } from './codeBoot.ts';
import { clearStaleProfileLock } from './profileLock.ts';
import { keepDisplayMediaHandler } from './displayMedia.ts';

const RELEASES_URL = 'https://github.com/3kh0/slick/releases';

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

// Before findSlackAsar: this can replace the bundle it resolves. Only load
// slackUpdater eagerly when a staged macOS update is actually waiting on disk.
let slackUpdaterPromise: Promise<SlackUpdater> | null = null;
const getSlackUpdater = () =>
  (slackUpdaterPromise ??= import('./slackUpdater.js').then(({ createSlackUpdater }) =>
    createSlackUpdater({ version, slackApp: macSlackApp() }),
  ));
if (process.platform === 'darwin' && fs.existsSync(path.join(settingsDir(), 'slack-staging', 'staged.json'))) {
  (await getSlackUpdater()).applyStagedIfAny();
}

const slackAsar = findSlackAsar();

if (!slackAsar && process.platform === 'linux' && process.arch === 'arm64' && !process.env.SLICK_SLACK_RESOURCES) {
  app.whenReady().then(async () => {
    try {
      const { downloadLinuxArm64Slack } = await import('./linuxArm64Slack.js');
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
  await startSlack(slackAsar);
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

async function startSlack(asar: string) {
  const slackElectron = slackElectronVersion(asar);
  const mismatch = electronMajorMismatch(slackElectron);
  if (mismatch) {
    askLaunchAnyway(asar, slackElectron, mismatch);
    return;
  }

  if (process.platform === 'linux' && process.arch === 'arm64') {
    const { prepareLinuxArm64Natives } = await import('./windowsNatives.js');
    prepareLinuxArm64Natives(asar, slickResourcesPath);
  }
  if (process.platform === 'win32') {
    try {
      const { prepareWindowsNatives } = await import('./windowsNatives.js');
      if (prepareWindowsNatives(asar)) console.log('[slick] mirrored Slack native modules');
    } catch (error) {
      // Slack's own require() reports the failure that matters, if any.
      console.error('[slick] could not mirror Slack native modules:', error);
    }
  }

  // Before app-ready: privileged schemes and switches must register that early.
  registerMainPlugins(mainPlugins, pluginMeta);
  const rawSettings = readBootSettings();
  setBootSettingsCache(rawSettings);
  // Null means the file didn't parse: keep defaults rather than obey a damaged file.
  const stored = rawSettings !== undefined ? readStoredSettings(rawSettings) : null;
  if (stored) updateSettings(stored);
  bootMainPlugins();

  // Packaged builds carry the icon in the bundle, exe or .desktop entry; a bare Electron binary shows Electron's.
  let appIconPromise: Promise<typeof import('./appIcon.js')> | null = null;
  const getAppIcon = () => (appIconPromise ??= import('./appIcon.js'));
  if (!app.isPackaged) {
    app.on('browser-window-created', (_event, window) => {
      void getAppIcon().then(({ applyWindowIcon, defaultAppIcon }) => {
        if (!window.isDestroyed()) applyWindowIcon(window, defaultAppIcon());
      });
    });
  }
  const label = devLabel(app.isPackaged);
  const onWindow = (window: Electron.BrowserWindow) => {
    if (label) labelWindow(window, label, process.platform);
    windowCreated(window);
  };
  if (inBackground()) keepInBackground();
  app.once('ready', () => keepDisplayMediaHandler(session.defaultSession));
  applyPatches(asar, slickResourcesPath, onWindow, interceptAccountSignIn, popupOptionsFromPlugins);
  setupBridge();
  setupPluginRpc();

  // patch.ts no-ops Slack's autoUpdater, so Slick updates both itself and Slack.
  let updaterPromise: Promise<Updater> | null = null;
  const getUpdater = () =>
    (updaterPromise ??= import('./updater.js').then(({ createUpdater }) =>
      createUpdater({ version, build, resources: slickResourcesPath }),
    ));
  setupUpdaterBridge(getUpdater, () => updaterPromise !== null);
  let cookieLoginPromise: Promise<ReturnType<typeof import('./windows/cookieLogin.js').createCookieLogin>> | null =
    null;
  const getCookieLogin = () =>
    (cookieLoginPromise ??= Promise.all([import('./windows/cookieLogin.js'), import('./cookieLogin.js')]).then(
      ([{ createCookieLogin }, { loginWithCookies }]) =>
        createCookieLogin(path.join(__dirname, 'cookieLoginPreload.js'), (target, value) =>
          loginWithCookies(target, value, accountNavigation.navigate),
        ),
    ));
  // The sign-in page button sends its IPC before anything else would load the handler.
  app.once('browser-window-created', () => void getCookieLogin());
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
    checkForUpdates: () => void getUpdater().then((u) => u.manualCheckForUpdates()),
    cookieLogin: () => void getCookieLogin().then((cl) => cl.open()),
  });
  if (codeBuild) {
    app.once('browser-window-created', (_event, win) => {
      win.webContents.once('did-finish-load', () => markCodeHealthy(codeBuild));
    });
  }

  const saveWarmCache = warmCache(path.join(settingsDir(), 'slack-code-cache'));
  app.whenReady().then(async () => {
    setupSession(
      codeBuild ? [__dirname, slickResourcesPath] : [slickResourcesPath, __dirname],
      path.join(__dirname, 'preload.js'),
    );
    await readyMainPlugins();
    const deferred = setTimeout(() => {
      try {
        flushCompileCache?.();
      } catch {}
      try {
        saveWarmCache();
      } catch (error) {
        console.error("[slick] could not save Slack's code cache:", error);
      }
      void getUpdater().then((u) => u.scheduleUpdateChecks());
      void getSlackUpdater().then((u) => u.scheduleChecks());
      void import('./codePack.ts')
        .then(({ pruneCode }) => pruneCode(readShell(slickResourcesPath)))
        .catch((error) => console.error('[slick] could not clean up installed code:', error));
      if (process.env.SLICK_HOT) {
        void import('./hot.js').then(({ watchHotUpdates }) => watchHotUpdates(path.join(__dirname, 'hot')));
      }
      if (app.isPackaged) {
        void import('./iconRefresh.js').then(({ refreshInstalledIcons }) =>
          refreshInstalledIcons(slickResourcesPath, true),
        );
      } else {
        void getAppIcon().then(({ applyAppIcon, defaultAppIcon }) => applyAppIcon(defaultAppIcon()));
      }
      watchSettings((text, settings) => {
        setBootSettingsCache(text);
        updateSettings(settings);
        broadcast('slick:settings-changed', text);
      });
    }, 1500);
    deferred.unref();
  });

  process.on('uncaughtException', (error) => console.error('[slick] uncaught exception:', error));
  process.on('unhandledRejection', (reason) => console.error('[slick] unhandled rejection:', reason));

  console.log(
    `[slick] ${version} (Electron ${process.versions.electron}) loading Slack (Electron ${slackElectron || '?'}) from ${asar}`,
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
