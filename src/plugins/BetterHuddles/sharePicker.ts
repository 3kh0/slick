import { app, BrowserWindow, desktopCapturer, screen } from 'electron';
import type { MainCtx } from '../../shared/main.ts';
import { rememberWindowsShare } from './windowsInk.ts';
import { startWindowsAudio } from './windowsAudio.ts';
import { pickerPage } from './sharePickerPage.ts';
import type { ShareSource } from './media/shareAudio.ts';

const LAST_TAB = 'share-picker-tab';

function customPicker() {
  if (process.platform !== 'linux') return process.platform === 'win32';
  const ozone = app.commandLine.getSwitchValue('ozone-platform');
  if (ozone === 'wayland' || ozone === 'x11') return ozone === 'x11';
  return process.env.XDG_SESSION_TYPE !== 'wayland' && !process.env.WAYLAND_DISPLAY;
}

function bounds(owner: Electron.BrowserWindow, x: unknown, y: unknown) {
  const rect = owner.getContentBounds();
  const zoom = owner.webContents.getZoomFactor();
  const clamp = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, v)));
  const left = rect.x + clamp(typeof x === 'number' && Number.isFinite(x) ? x * zoom : rect.width / 2, 0, rect.width);
  const top = rect.y + clamp(typeof y === 'number' && Number.isFinite(y) ? y * zoom : rect.height - 60, 0, rect.height);
  const area = screen.getDisplayNearestPoint({ x: left, y: top }).workArea;
  const width = Math.min(388, area.width - 16);
  const height = Math.min(364, area.height - 16);
  return {
    width,
    height,
    x: clamp(left - width / 2, area.x + 8, area.x + area.width - width - 8),
    y: clamp(top - height - 10, area.y + 8, area.y + area.height - height - 8),
  };
}

async function choose(
  ctx: MainCtx,
  owner: Electron.BrowserWindow,
  x: unknown,
  y: unknown,
  audio: boolean,
  signal: AbortSignal,
) {
  // Keep other apps' window titles and thumbnails out of Slack's renderer.
  const popup = new BrowserWindow({
    ...bounds(owner, x, y),
    parent: owner,
    frame: false,
    resizable: false,
    show: false,
    transparent: true,
    skipTaskbar: true,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'slick-huddle-picker' },
  });
  const page = popup.webContents;
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', (e) => e.preventDefault());
  const close = () => {
    if (!popup.isDestroyed()) popup.destroy();
  };
  signal.addEventListener('abort', close, { once: true });
  popup.once('blur', close);
  owner.once('move', close);
  owner.once('resize', close);
  try {
    const sources = desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
    });
    const [, list, tab] = await Promise.all([
      page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(pickerPage)),
      sources,
      ctx.storage.read(LAST_TAB).catch(() => null),
    ]);
    if (popup.isDestroyed()) return;
    const items = list.map((s) => ({
      name: s.name,
      screen: s.id.startsWith('screen:'),
      image: s.thumbnail.isEmpty() ? '' : 'data:image/jpeg;base64,' + s.thumbnail.toJPEG(80).toString('base64'),
    }));
    const screenFirst =
      tab === JSON.stringify('screen') ? items.some((item) => item.screen) : !items.some((item) => !item.screen);
    const linuxHint =
      process.platform === 'linux' && audio
        ? ctx.settings.linuxShareApp
          ? 'Audio from the chosen app only'
          : 'Desktop audio except Slick and Slack'
        : '';
    await page.executeJavaScript(
      `window.populate(${JSON.stringify(items)},${audio},${screenFirst},${JSON.stringify(linuxHint)})`,
    );
    const result = page.executeJavaScript('window.choice');
    const closed = new Promise<undefined>((resolve) => popup.once('closed', () => resolve(undefined)));
    popup.show();
    const index = await Promise.race([result, closed]);
    if (!signal.aborted && Number.isInteger(index)) return list[index];
  } catch (error) {
    if (!popup.isDestroyed()) throw error;
  } finally {
    signal.removeEventListener('abort', close);
    owner.off('move', close);
    owner.off('resize', close);
    close();
  }
}

type Pending = {
  sender: Electron.WebContents;
  key: string;
  release: () => void;
  result?: ShareSource | 'cancelled';
  windows?: { id: string; displayId: string; audio: boolean };
};
let pending: Pending | undefined;

export function stopPicker() {
  const current = pending;
  pending = undefined;
  current?.release();
}
export async function finishPicker(ctx: MainCtx, sender: Electron.WebContents, key: unknown, success: unknown) {
  if (!pending || pending.sender !== sender || pending.key !== key) return;
  const { result, windows, key: requestKey } = pending;
  stopPicker();
  if (!result || result === 'cancelled') return result;
  if (success === true) void ctx.storage.write(LAST_TAB, JSON.stringify(result)).catch(() => {});
  if (success === true && windows) {
    rememberWindowsShare(sender, requestKey, windows);
    if (windows.audio)
      return { source: result, sampleRate: await startWindowsAudio(ctx, sender, requestKey, windows.id) };
  }
  return { source: result };
}
export function preparePicker(
  ctx: MainCtx,
  sender: Electron.WebContents,
  owner: Electron.BrowserWindow,
  key: string,
  x: unknown,
  y: unknown,
  includeAudio: unknown,
) {
  if (!customPicker()) return false;
  if (pending) throw new Error('The screen picker is already open.');
  const controller = new AbortController();
  let started = false;
  const unregister = ctx.media.onDisplayMediaRequest(async (request) => {
    if (
      started ||
      !request.videoRequested ||
      sender.isDestroyed() ||
      request.frame !== sender.mainFrame ||
      owner.isDestroyed()
    )
      return null;
    started = true;
    const audio = includeAudio === true && ctx.settings.shareAudio === true;
    const video = await choose(ctx, owner, x, y, audio, controller.signal);
    if (!video || controller.signal.aborted) {
      current.result = 'cancelled';
      return null;
    }
    current.result = video.id.startsWith('screen:') ? 'screen' : 'window';
    if (process.platform === 'win32') current.windows = { id: video.id, displayId: video.display_id, audio };
    return { video };
  });
  const timer = setTimeout(stopPicker, 120000);
  sender.once('destroyed', stopPicker);
  sender.once('render-process-gone', stopPicker);
  sender.once('did-navigate', stopPicker);
  const current: Pending = {
    sender,
    key,
    release() {
      clearTimeout(timer);
      sender.off('destroyed', stopPicker);
      sender.off('render-process-gone', stopPicker);
      sender.off('did-navigate', stopPicker);
      controller.abort();
      unregister();
    },
  };
  pending = current;
  return true;
}
