import { BrowserWindow, screen } from 'electron';
import type { SlickMainPlugin } from '$slick';
import { id } from './meta.ts';
import { isPipFrameName, isSize, isWindowRect, resizePipRect } from './ui/windowRect.ts';

const floating = new WeakSet<Electron.BrowserWindow>();

/** The picture-in-picture popup this Slack page opened under `frameName`. */
function findPipWindow(sender: Electron.WebContents, frameName: string): Electron.BrowserWindow | undefined {
  const page = sender.mainFrame;
  return BrowserWindow.getAllWindows().find((window) => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return false;
    const { mainFrame, opener } = window.webContents;
    return mainFrame.name === frameName && opener?.processId === page.processId && opener.routingId === page.routingId;
  });
}

const mac = process.platform === 'darwin';

export default {
  id,
  capabilities: [],
  /** Picture in picture: no title bar or window buttons, above other apps, out of Mission Control and the taskbar. */
  popup(_ctx, { frameName }) {
    if (!isPipFrameName(frameName)) return;
    return {
      frame: false,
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
    /** Floats the window above other apps (and on every desktop), then sizes it on its display. */
    fitPip(_ctx, [frameName, bounds, minimum, resizable], sender) {
      if (!isPipFrameName(frameName) || !isWindowRect(bounds) || !isSize(minimum) || typeof resizable !== 'boolean')
        throw new Error('bad arguments');
      const window = findPipWindow(sender, frameName);
      if (!window) return false;
      if (!floating.has(window)) {
        floating.add(window);
        window.setAlwaysOnTop(true, 'floating');
        // Without skipTransformProcessType, macOS hides Slack's Dock icon to float over full-screen apps.
        window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
        window.setFullScreenable(false);
        window.setSkipTaskbar(true);
        if (mac) window.setHiddenInMissionControl(true);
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
      window.setResizable(resizable);
      window.setBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
      window.setMinimumSize(Math.round(minimum.width), Math.round(minimum.height));
      if (mac) window.invalidateShadow();
      return true;
    },
  },
} satisfies SlickMainPlugin;
