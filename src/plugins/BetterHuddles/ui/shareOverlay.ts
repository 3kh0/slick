import type { PluginChannel } from '../../../app/bridge.ts';
import type { HuddleCall } from '../huddleCall.ts';
import { attachInk } from './ink.ts';
import { INK_FRAME_PREFIX } from './windowRect.ts';

export function installShareOverlay(call: HuddleCall, main: PluginChannel, unavailable: () => void) {
  const {
    annotations: { allowed, pen },
  } = call;
  let close: (() => void) | undefined;
  function sync() {
    const { screenSharing, localAttendeeId } = call.state.get();
    if (!screenSharing || !allowed.get().has(localAttendeeId)) {
      close?.();
      close = undefined;
      return;
    }
    if (close) return;
    const name = INK_FRAME_PREFIX + crypto.randomUUID();
    const overlay = window.open('about:blank', name, 'popup=yes,width=1,height=1');
    if (!overlay) {
      unavailable();
      return;
    }
    const doc = overlay.document;
    doc.title = 'Huddle drawing';
    doc.documentElement.style.cssText = 'background:transparent!important;overflow:hidden';
    doc.body.style.cssText = 'margin:0;background:transparent!important';
    const canvas = doc.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;cursor:crosshair;touch-action:none';
    const finish = () => pen.set(false);
    const button = doc.createElement('button');
    button.textContent = 'Done drawing';
    button.style.cssText =
      'position:fixed;top:14px;left:50%;transform:translateX(-50%);border:0;border-radius:18px;padding:9px 18px;background:#202124;color:white;font:600 13px system-ui;cursor:pointer';
    button.addEventListener('click', finish);
    doc.body.append(canvas, button);
    const detach = attachInk(canvas, call.annotations, localAttendeeId, finish);
    let disposed = false;
    function update() {
      const active = pen.get();
      button.hidden = !active;
      // Fully transparent pixels on Windows can pass clicks through to the shared app.
      if (navigator.platform.startsWith('Win')) canvas.style.background = active ? 'rgba(0,0,0,0.01)' : '';
      canvas.style.pointerEvents = active ? 'auto' : 'none';
      void main
        .call<boolean>('showInk', name, active)
        .catch(() => false)
        .then((ok) => {
          if (disposed) return;
          if (ok) call.annotations.overlay.set(true);
          else {
            close?.();
            unavailable();
          }
        });
    }
    const off = pen.subscribe(update);
    close = () => {
      if (disposed) return;
      disposed = true;
      call.annotations.overlay.set(false);
      off();
      detach();
      if (!overlay.closed) overlay.close();
      if (pen.get()) finish();
    };
    overlay.addEventListener('pagehide', close, { once: true });
    update();
  }
  const unsubscribe = allowed.subscribe(sync);
  sync();
  return () => {
    unsubscribe();
    close?.();
  };
}
