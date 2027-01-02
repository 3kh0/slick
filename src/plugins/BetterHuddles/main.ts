import { nativeShortcut } from './nativeShortcut.ts';
import { audioApps, startLinuxAudio, stopLinuxAudio } from './linuxAudio.ts';
import { showWindowsInk, forgetWindowsShare } from './windowsInk.ts';
import { stopWindowsAudio } from './windowsAudio.ts';
import { preparePicker, finishPicker, stopPicker } from './sharePicker.ts';
import { captureRpc, loadHuddleNative, stopCapture, sharingBounds } from './macCapture.ts';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { app, BrowserWindow, screen, shell, globalShortcut, powerMonitor } from 'electron';
import type { MainCtx, SlickMainPlugin } from '$slick';
import { id, muteKeys } from './meta.ts';
import {
  INK_FRAME_PREFIX,
  isPipFrameName,
  isPopoutFrameName,
  isSize,
  isWindowRect,
  resizePipRect,
} from './ui/windowRect.ts';

const slickPids = () => new Set([process.pid, ...app.getAppMetrics().map((metric) => metric.pid)]);

const floating = new WeakSet<Electron.BrowserWindow>();

function applyOnTop(window: Electron.BrowserWindow, onTop: boolean) {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  if (isPopoutFrameName(window.webContents.mainFrame.name)) window.setAlwaysOnTop(onTop);
}

function findCallWindow(sender: Electron.WebContents, frameName: string): Electron.BrowserWindow | undefined {
  const page = sender.mainFrame;
  return BrowserWindow.getAllWindows().find((window) => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return false;
    const { mainFrame, opener } = window.webContents;
    return mainFrame.name === frameName && opener?.processId === page.processId && opener.routingId === page.routingId;
  });
}

/** Opens it where it still fits after a display is gone, and tells the page where it ends up. */
function trackPopout(ctx: MainCtx, window: Electron.BrowserWindow) {
  const bounds = window.getBounds();
  const { workArea } = screen.getDisplayMatching(bounds);
  const asRect = ({ x, y, width, height }: Electron.Rectangle) => ({ left: x, top: y, width, height });
  const { left, top, width, height } = resizePipRect(asRect(bounds), bounds, asRect(workArea));
  if (left !== bounds.x || top !== bounds.y || width !== bounds.width || height !== bounds.height)
    window.setBounds({ x: left, y: top, width, height });
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Leaves out full screen and maximised.
  const report = () => {
    clearTimeout(timer);
    if (!window.isDestroyed()) ctx.emit('popoutBounds', asRect(window.getNormalBounds()));
  };
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(report, 300);
  };
  window.on('resize', changed);
  window.on('move', changed);
  window.on('close', report);
  window.on('closed', () => clearTimeout(timer));
}

function focusWindow(window: Electron.BrowserWindow | null | undefined) {
  if (!window || window.isDestroyed()) return false;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  return true;
}

const mac = process.platform === 'darwin';
const canToggleFocus = mac || process.platform === 'win32';

const savedTranscripts = new Set<string>();

/** Writes `text` to `name` in `folder`, as "name (2).txt" and so on if that's taken. */
async function saveNewFile(folder: string, name: string, text: string): Promise<string> {
  const { name: stem, ext } = path.parse(name);
  for (let copy = 1; copy < 1000; copy++) {
    const file = path.join(folder, copy === 1 ? name : `${stem} (${copy})${ext}`);
    try {
      await fs.writeFile(file, text, { encoding: 'utf8', flag: 'wx' });
      savedTranscripts.add(file);
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('Too many transcripts with that name in Downloads.');
}

let shortcut:
  | { owner: Electron.WebContents; key: string; stop?: () => void; releaseTimer?: ReturnType<typeof setInterval> }
  | undefined;
function muteKeyReader(key: string) {
  try {
    const native = loadHuddleNative();
    if (native?.muteShortcutHeld) return () => native.muteShortcutHeld(key.endsWith('Space'), key.startsWith('Alt'));
  } catch {
    // Older desktop builds only support a global toggle.
  }
}

function ownShortcut(owner: Electron.WebContents, key: string, stop?: () => void) {
  shortcut = { owner, key, stop };
  owner.once('destroyed', releaseShortcut);
  owner.once('render-process-gone', releaseShortcut);
  owner.on('did-start-navigation', onNavigate);
}
function releaseShortcut() {
  if (!shortcut) return;
  clearInterval(shortcut.releaseTimer);
  if (shortcut.stop) shortcut.stop();
  else globalShortcut.unregister(shortcut.key);
  shortcut.owner.off('render-process-gone', releaseShortcut);
  shortcut.owner.off('destroyed', releaseShortcut);
  shortcut.owner.off('did-start-navigation', onNavigate);
  shortcut = undefined;
}
function onNavigate(_event: Electron.Event, _url: string, inPlace: boolean, main: boolean) {
  if (main && !inPlace) releaseShortcut();
}

export default {
  ready(ctx) {
    let onTop = ctx.settings.alwaysOnTop === true;
    const unsubscribe = ctx.onSettingsChange((settings) => {
      const next = settings.alwaysOnTop === true;
      if (next === onTop) return;
      onTop = next;
      for (const window of BrowserWindow.getAllWindows()) applyOnTop(window, onTop);
    });
    const lock = () => ctx.emit('lock');
    powerMonitor.on('lock-screen', lock);
    return () => {
      unsubscribe();
      stopCapture();
      stopPicker();
      forgetWindowsShare();
      stopWindowsAudio();
      stopLinuxAudio();
      powerMonitor.off('lock-screen', lock);
      releaseShortcut();
    };
  },
  id,
  capabilities: ['media'],
  window(ctx, window) {
    applyOnTop(window, ctx.settings.alwaysOnTop === true);
    if (isPopoutFrameName(window.webContents.mainFrame.name)) trackPopout(ctx, window);
  },
  /** Picture in picture: no title bar or window buttons, above other apps, out of Mission Control and the taskbar. */
  popup(_ctx, { frameName }) {
    if (frameName.startsWith(INK_FRAME_PREFIX))
      return {
        show: false,
        transparent: true,
        frame: false,
        hasShadow: false,
        backgroundColor: '#00000000',
        skipTaskbar: true,
        focusable: false,
        hiddenInMissionControl: true,
        fullscreenable: false,
        resizable: false,
      };
    if (mac && isPopoutFrameName(frameName)) return { acceptFirstMouse: true };
    if (!isPipFrameName(frameName)) return;
    return {
      frame: false,
      show: false,
      // Clicking a floating control must not activate Slack when the card closes.
      ...(canToggleFocus ? { focusable: false, acceptFirstMouse: true } : {}),
      // Transparent windows can't be resized on Windows and Linux, so only macOS gets the card's rounded corners.
      ...(mac ? { transparent: true, backgroundColor: '#00000000', type: 'panel' } : {}),
      hasShadow: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hiddenInMissionControl: true,
    };
  },
  rpc: {
    ...captureRpc,
    prepareSharePicker(ctx, [key, frameName, x, y, audio], sender) {
      const owner =
        isPopoutFrameName(frameName) || isPipFrameName(frameName)
          ? findCallWindow(sender, frameName)
          : BrowserWindow.fromWebContents(sender);
      if (!owner || typeof key !== 'string' || key.length > 64) throw new Error('Missing share window');
      return preparePicker(ctx, sender, owner, key, x, y, audio);
    },
    finishSharePicker(ctx, [key, success], sender) {
      return finishPicker(ctx, sender, key, success);
    },
    linuxAudioApps() {
      return audioApps(slickPids);
    },
    startLinuxAudio(ctx, [key], sender) {
      return startLinuxAudio(ctx, sender, key, slickPids);
    },
    stopLinuxAudio(_ctx, [key], sender) {
      stopLinuxAudio(sender, key);
    },
    stopWindowsShare(_ctx, [key], sender) {
      forgetWindowsShare(sender, key);
      stopWindowsAudio(sender, key);
    },
    showInk(ctx, [name, active], sender) {
      if (
        !ctx.settings.allowDrawing ||
        typeof name !== 'string' ||
        !name.startsWith(INK_FRAME_PREFIX) ||
        typeof active !== 'boolean'
      )
        return false;
      const window = findCallWindow(sender, name);
      if (process.platform === 'win32' && window) return showWindowsInk(ctx, sender, window, active);
      const bounds = sharingBounds(sender);
      if (!window || !bounds) return false;
      window.setIgnoreMouseEvents(!active);
      if (!floating.has(window)) {
        floating.add(window);
        window.setContentProtection(true);
        window.setAlwaysOnTop(true, 'floating');
        window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
        window.setBounds(bounds);
        window.showInactive();
        const follow = setInterval(() => {
          const rect = sharingBounds(sender);
          if (!rect || !ctx.settings.allowDrawing || sender.isDestroyed()) {
            window.close();
            return;
          }
          const previous = window.getBounds();
          if (
            previous.x !== rect.x ||
            previous.y !== rect.y ||
            previous.width !== rect.width ||
            previous.height !== rect.height
          )
            window.setBounds(rect);
        }, 300);
        window.once('closed', () => clearInterval(follow));
      }
      return true;
    },
    async waitForMuteKeyRelease(_ctx, [key], sender) {
      if (typeof key !== 'string' || !muteKeys.some((option) => option.value === key)) return false;
      const held = muteKeyReader(key);
      if (!held?.()) return false;
      do {
        await delay(20);
      } while (!sender.isDestroyed() && held());
      return true;
    },
    muteShortcut(ctx, [key], sender) {
      if (shortcut && shortcut.owner !== sender) return false;
      releaseShortcut();
      if (!key) return true;
      if (typeof key !== 'string' || !muteKeys.some((option) => option.value === key)) return false;
      if (!mac) {
        ownShortcut(sender, key, nativeShortcut(ctx, sender, key, releaseShortcut));
        return true;
      }
      if (globalShortcut.isRegistered(key)) return false;
      const held = muteKeyReader(key);
      let lastTap = -Infinity;
      const emit = (phase: 'down' | 'up' | 'tap') =>
        ctx.emitTo(sender, 'muteShortcut', { key, phase, time: performance.now() });
      const pressed = () => {
        const active = shortcut;
        if (!active || active.releaseTimer) return;
        if (!held?.()) {
          const now = performance.now();
          if (now - lastTap >= 300) emit('tap');
          lastTap = now;
          return;
        }
        emit('down');
        active.releaseTimer = setInterval(() => {
          if (held()) return;
          clearInterval(active.releaseTimer);
          active.releaseTimer = undefined;
          emit('up');
        }, 20);
      };
      if (!globalShortcut.register(key, pressed)) return false;
      ownShortcut(sender, key);
      return true;
    },
    /** Saves an exported transcript to your Downloads folder, next to any earlier one; resolves to its path. */
    saveTranscript(_ctx, [fileName, text]) {
      if (typeof fileName !== 'string' || typeof text !== 'string' || !fileName.endsWith('.txt'))
        throw new Error('bad arguments');
      return saveNewFile(app.getPath('downloads'), path.basename(fileName), text);
    },
    /** Brings Slack's own window forward, from a click in the call's window or picture in picture. */
    focusSlack(_ctx, _args, sender) {
      return focusWindow(BrowserWindow.fromWebContents(sender));
    },
    focusHuddle(_ctx, [frameName], sender) {
      if (!isPopoutFrameName(frameName)) throw new Error('bad arguments');
      return focusWindow(findCallWindow(sender, frameName));
    },
    focusPip(_ctx, [frameName], sender) {
      if (!isPipFrameName(frameName)) throw new Error('bad arguments');
      const window = findCallWindow(sender, frameName);
      if (!window) return false;
      if (canToggleFocus) window.setFocusable(true);
      window.focus();
      return true;
    },
    movePip(_ctx, [frameName, left, top], sender) {
      if (
        !isPipFrameName(frameName) ||
        typeof left !== 'number' ||
        typeof top !== 'number' ||
        !Number.isSafeInteger(left) ||
        !Number.isSafeInteger(top)
      )
        throw new Error('bad arguments');
      // Chromium's moveTo also grows short windows to 100px tall.
      findCallWindow(sender, frameName)?.setPosition(left, top);
    },
    /** Shows a transcript saved by `saveTranscript` in Finder / Explorer. */
    showTranscript(_ctx, [file]) {
      if (typeof file !== 'string' || !savedTranscripts.has(file)) throw new Error('bad arguments');
      shell.showItemInFolder(file);
    },
    /** Floats the window above other apps (and on every desktop), then sizes it on its display. */
    fitPip(_ctx, [frameName, bounds, minimum], sender) {
      if (!isPipFrameName(frameName) || !isWindowRect(bounds) || !isSize(minimum)) throw new Error('bad arguments');
      const window = findCallWindow(sender, frameName);
      if (!window) return false;
      if (!floating.has(window)) {
        floating.add(window);
        window.setContentProtection(true);
        window.setAlwaysOnTop(true, 'pop-up-menu');
        // Without skipTransformProcessType, macOS hides Slack's Dock icon to float over full-screen apps.
        window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
        window.setFullScreenable(false);
        window.setSkipTaskbar(true);
        if (mac) {
          window.setHiddenInMissionControl(true);
          try {
            loadHuddleNative()?.preventPipActivation?.(window.getNativeWindowHandle());
          } catch (error) {
            console.warn('[slick] Could not prevent picture in picture from activating Slack:', error);
          }
        }
        if (canToggleFocus) {
          window.on('blur', () => {
            if (!window.isDestroyed()) window.setFocusable(false);
          });
        }
      }
      const display = screen.getDisplayMatching({
        x: bounds.left,
        y: bounds.top,
        width: bounds.width,
        height: bounds.height,
      }).workArea;
      const rect = resizePipRect(bounds, bounds, {
        left: display.x,
        top: display.y,
        width: display.width,
        height: display.height,
      });
      window.setMinimumSize(1, 1);
      window.setResizable(true);
      window.setBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
      window.setMinimumSize(Math.round(minimum.width), Math.round(minimum.height));
      if (!window.isVisible()) window.showInactive();
      if (mac) window.invalidateShadow();
      return true;
    },
  },
} satisfies SlickMainPlugin;
