import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { SlickMainPlugin } from '$slick';

interface HuddleNative {
  preventPipActivation?(handle: Buffer): void;
  muteShortcutHeld(space: boolean, option: boolean): boolean;
  watch(): void;
  source(): ['window' | 'screen', number, number, number, number] | undefined;
  start(send: (bytes: Uint8Array) => void, audioServicePid?: number): number | undefined;
  end(): void;
}
export function loadHuddleNative(): HuddleNative | undefined {
  if (process.platform !== 'darwin') return;
  const [major, minor] = process.getSystemVersion().split('.').map(Number);
  if (major < 15 || (major === 15 && minor < 2)) return;
  const file = 'HuddleCapture.node';
  const bundled = path.resolve(path.dirname(app.getPath('exe')), '../Resources', file);
  // Development builds put the plugin in dist/desktop/chunks and the addon one level up.
  const source = existsSync(bundled) ? bundled : path.resolve(import.meta.dirname, '..', file);
  return createRequire(import.meta.url)(source) as HuddleNative;
}
let request:
  | {
      owner: Electron.WebContents;
      key: string;
      picker: HuddleNative;
      timer: ReturnType<typeof setTimeout>;
      selected: boolean;
      audioLost?: () => void;
    }
  | undefined;
export function stopCapture() {
  if (!request) return;
  const { owner, timer, picker } = request;
  request = undefined;
  clearTimeout(timer);
  owner.off('destroyed', stopCapture);
  owner.off('render-process-gone', stopCapture);
  owner.off('did-start-navigation', navigated);
  app.off('child-process-gone', onProcessExit);
  picker.end();
}
function isAudioService(child: { serviceName?: string; name?: string }) {
  return child.serviceName === 'audio.mojom.AudioService' || child.name === 'Audio Service';
}
function onProcessExit(_event: Electron.Event, details: Electron.Details) {
  if (!isAudioService(details)) return;
  const lost = request?.audioLost;
  stopCapture();
  lost?.();
}
function navigated(_event: Electron.Event, _url: string, inPlace: boolean, main: boolean) {
  if (main && !inPlace) stopCapture();
}

export const captureRpc: NonNullable<SlickMainPlugin['rpc']> = {
  watchShare(_ctx, [key], sender) {
    if (request || typeof key !== 'string' || key.length > 64) return false;
    const picker = loadHuddleNative();
    if (!picker) return false;
    picker.watch();
    request = { owner: sender, key, picker, timer: setTimeout(stopCapture, 120000), selected: false };
    sender.once('destroyed', stopCapture);
    sender.once('render-process-gone', stopCapture);
    sender.on('did-start-navigation', navigated);
    return true;
  },
  selectedShare(ctx, [key, audio], sender) {
    if (!request || request.owner !== sender || request.key !== key || request.selected) return;
    const current = request;
    const source = current.picker.source();
    if (!source) return stopCapture();
    current.selected = true;
    clearTimeout(current.timer);
    const kind = source[0];
    if (audio !== true || ctx.settings.shareAudio !== true) return { source: kind };
    let pid: number | undefined;
    if (kind === 'screen') {
      const services = app.getAppMetrics().filter(isAudioService);
      if (services.length !== 1) return { source: kind };
      pid = services[0].pid;
      app.on('child-process-gone', onProcessExit);
    }
    const sampleRate = current.picker.start((samples) => {
      if (request === current && ctx.settings.shareAudio === true)
        ctx.emitTo(sender, 'shareAudio:' + current.key, samples);
    }, pid);
    if (sampleRate && kind === 'screen')
      current.audioLost = () => {
        if (!sender.isDestroyed()) ctx.emitTo(sender, 'shareAudioEnded:' + current.key, null);
      };
    return { source: kind, sampleRate };
  },
  stopShare(_ctx, [key], sender) {
    if (request?.owner === sender && request.key === key) stopCapture();
  },
};

export function sharingBounds(sender: Electron.WebContents) {
  if (!request?.selected || request.owner !== sender) return;
  const source = request.picker.source();
  if (!source) return;
  const [, x, y, width, height] = source.map((v) => Math.round(Number(v)));
  if (width > 0 && height > 0) return { x, y, width, height };
}
