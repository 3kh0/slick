import { app, BrowserWindow } from 'electron';

const emulated = new Map<BrowserWindow, () => void>();

// a background dev app on macOS refuses focus, and input to an unfocused page fires no focus events
const refusesFocus = () =>
  process.platform === 'darwin' && process.env.SLICK_BACKGROUND === '1' && !BrowserWindow.getFocusedWindow();

// stays on between calls, since a blur can close the menu a previous click opened
async function emulateFocus(window: BrowserWindow): Promise<void> {
  const { debugger: client } = window.webContents;
  if (emulated.has(window) && client.isAttached()) return;
  emulated.get(window)?.();
  const attached = !client.isAttached();
  if (attached) client.attach('1.3');
  const release = () => {
    emulated.delete(window);
    window.off('focus', release);
    window.off('closed', release);
    if (window.isDestroyed() || !client.isAttached()) return;
    if (attached) client.detach();
    else void client.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
  };
  emulated.set(window, release);
  window.once('focus', release);
  window.once('closed', release);
  try {
    await client.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  } catch (error) {
    release();
    throw error;
  }
}

export async function focusForInput(window: BrowserWindow): Promise<void> {
  window.show();
  app.focus({ steal: true });
  window.focus();
  window.webContents.focus();
  if (refusesFocus()) await emulateFocus(window);
}

export function releaseFocus(): void {
  for (const release of emulated.values()) release();
}
