// tracks captured together; only a capture that reaches a sender is ours to pause (Clips records, never sends)
type Capture = { sent: boolean };
type Share = { capture: Capture; wanted: boolean; video?: HTMLVideoElement; still?: HTMLCanvasElement };
type Sender = {
  pc: RTCPeerConnection;
  track: MediaStreamTrack | null;
  // what we last handed the sender; sender.track lags behind pending swaps
  out: MediaStreamTrack | null;
  // stays set after the video ends, so its audio is not released mid-pause
  sharedVideo?: boolean;
  frozen?: MediaStreamTrack;
  timer?: number;
};

function drawBadge(canvas: HTMLCanvasElement, path: string) {
  const context = canvas.getContext('2d')!;
  const size = Math.max(28, Math.min(96, Math.round(canvas.height * 0.055)));
  context.save();
  context.translate(canvas.width - size * 1.2, size * 0.2);
  context.scale(size / 20, size / 20);
  context.shadowColor = 'rgba(0,0,0,0.8)';
  context.shadowBlur = size * 0.15;
  context.fillStyle = '#fff';
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- canvas fill, not Array#fill
  context.fill(new Path2D(path), 'evenodd');
  context.restore();
}

// the frame on screen right now, or a black card; never a later one
function snapshot(share: Share, track: MediaStreamTrack, badge: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ready = share.video && share.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  const size = track.getSettings();
  canvas.width = (ready && share.video!.videoWidth) || size.width || 1280;
  canvas.height = (ready && share.video!.videoHeight) || size.height || 720;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  try {
    if (ready) context.drawImage(share.video!, 0, 0);
    drawBadge(canvas, badge);
  } catch {
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

// `paused` is the user's intent: every sent share obeys it until `resume`, including new ones
export function createPauser(badge: () => string, onChange: () => void) {
  const shares = new Map<MediaStreamTrack, Share>();
  const senders = new Map<RTCRtpSender, Sender>();
  let paused = false;
  let disposed = false;

  const nativeReplace = RTCRtpSender.prototype.replaceTrack;
  const nativeEnabled = Object.getOwnPropertyDescriptor(MediaStreamTrack.prototype, 'enabled')!;
  const restores: (() => void)[] = [];

  const setEnabled = (track: MediaStreamTrack, on: boolean) => nativeEnabled.set!.call(track, on);

  // audio captured mid-pause is muted at once: processed, it reaches a sender as a track we don't know
  const muted = (share: Share, t: MediaStreamTrack) => paused && (share.capture.sent || t.kind === 'audio');

  function prune() {
    for (const [sender, entry] of senders) {
      if (entry.pc.signalingState !== 'closed') continue;
      thaw(entry);
      senders.delete(sender);
    }
    for (const t of shares.keys()) if (t.readyState === 'ended') forget(t);
  }

  function adopt(track: MediaStreamTrack, capture: Capture = { sent: false }) {
    if (disposed || shares.has(track) || track.readyState === 'ended') return;
    prune();
    const share: Share = { capture, wanted: nativeEnabled.get!.call(track) };
    shares.set(track, share);
    // Slack's own mute toggles must neither unpause nor be lost by resuming
    Object.defineProperty(track, 'enabled', {
      configurable: true,
      get: () => share.wanted,
      set: (on: boolean) => {
        share.wanted = !!on;
        setEnabled(track, share.wanted && !muted(share, track));
      },
    });
    if (track.kind === 'video') {
      // kept playing so pause has the current frame at hand
      share.video = document.createElement('video');
      share.video.muted = true;
      share.video.srcObject = new MediaStream([track]);
      void share.video.play().catch(() => {});
    }
    if (muted(share, track)) setEnabled(track, false);
  }

  function forget(track: MediaStreamTrack) {
    const share = shares.get(track);
    if (!share) return;
    if (share.video) share.video.srcObject = null;
    delete (track as { enabled?: boolean }).enabled;
    shares.delete(track);
  }

  const isDisplay = (track: MediaStreamTrack) => !!(track.getSettings() as { displaySurface?: string }).displaySurface;

  const carriesShare = (pc: RTCPeerConnection) =>
    [...senders.values()].some((entry) => entry.pc === pc && entry.sharedVideo);

  const holds = (entry: Sender) =>
    paused && !!entry.track && (shares.has(entry.track) || (entry.track.kind === 'audio' && carriesShare(entry.pc)));

  function thaw(entry: Sender) {
    clearInterval(entry.timer);
    entry.frozen?.stop();
    entry.frozen = entry.timer = undefined;
  }

  function markSent(t: MediaStreamTrack) {
    const share = shares.get(t);
    if (!share) return;
    share.capture.sent = true;
    if (!paused) return;
    for (const [other, its] of shares) if (its.capture === share.capture) setEnabled(other, false);
  }

  function frozenTrack(entry: Sender): MediaStreamTrack | null {
    const track = entry.track!;
    if (track.kind !== 'video') return null;
    if (entry.frozen) return entry.frozen;
    try {
      const share = shares.get(track)!;
      const still = (share.still ??= snapshot(share, track, badge()));
      const canvas = document.createElement('canvas');
      canvas.width = still.width;
      canvas.height = still.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(still, 0, 0);
      entry.frozen = canvas.captureStream(5).getVideoTracks()[0]!;
      // a canvas only emits frames when drawn, and late joiners need one
      entry.timer = window.setInterval(() => {
        if (entry.pc.signalingState === 'closed') return thaw(entry);
        context.drawImage(still, 0, 0);
      }, 500);
      return entry.frozen;
    } catch {
      return null;
    }
  }

  // puts on the wire whatever the pause state says this sender may send
  function apply(sender: RTCRtpSender, entry: Sender): Promise<void> {
    const held = holds(entry);
    if (!held) thaw(entry);
    const out = held ? frozenTrack(entry) : entry.track;
    entry.out = out;
    const sent = nativeReplace.call(sender, out);
    // send nothing rather than live pixels
    return sent.catch((error) => {
      if (entry.out === out) entry.out = null;
      if (held && out) return nativeReplace.call(sender, null);
      throw error;
    });
  }

  function applyAll() {
    prune();
    for (const [sender, entry] of senders) {
      const want = !holds(entry) ? entry.track : entry.track!.kind === 'video' ? (entry.frozen ?? undefined) : null;
      if (want !== entry.out) void apply(sender, entry).catch(() => {});
    }
  }

  function register(pc: RTCPeerConnection, sender: RTCRtpSender, next: MediaStreamTrack | null): Sender {
    let entry = senders.get(sender);
    if (!entry) senders.set(sender, (entry = { pc, track: next, out: next }));
    if (next) {
      if (next.kind === 'video' && isDisplay(next)) adopt(next);
      markSent(next);
      if (next.kind === 'video' && shares.has(next)) entry.sharedVideo = true;
    }
    return entry;
  }

  function scan(pc: RTCPeerConnection) {
    for (const sender of pc.getSenders()) {
      // a held sender's own track is our substitute, not Slack's
      if (!senders.has(sender) && sender.track) register(pc, sender, sender.track);
    }
  }

  function wrap<T extends object>(target: T, name: keyof T, around: (original: any) => any) {
    const original = target[name];
    const wrapped = around(original);
    target[name] = wrapped;
    restores.push(() => {
      if (target[name] === wrapped) target[name] = original;
    });
  }

  const owner = new WeakMap<RTCRtpSender, RTCPeerConnection>();
  const proto = RTCPeerConnection.prototype;

  for (const name of ['addTrack', 'addTransceiver'] as const) {
    wrap(proto, name, (original) => {
      return function (this: RTCPeerConnection, ...args: unknown[]) {
        const result = original.apply(this, args);
        const sender: RTCRtpSender = 'sender' in result ? result.sender : result;
        owner.set(sender, this);
        if (!disposed) {
          prune();
          const entry = register(this, sender, sender.track);
          // addTrack can reuse a sender we already know
          thaw(entry);
          entry.track = entry.out = sender.track;
          if (sender.track) markSent(sender.track);
          if (paused) applyAll();
        }
        return result;
      };
    });
  }

  wrap(proto, 'removeTrack', (original) => {
    return function (this: RTCPeerConnection, sender: RTCRtpSender) {
      original.call(this, sender);
      const entry = senders.get(sender);
      if (!entry) return;
      thaw(entry);
      entry.track = entry.out = null;
    };
  });

  // getStats is polled during a call, so it finds connections made before we started
  wrap(proto, 'getStats', (original) => {
    return function (this: RTCPeerConnection, ...args: unknown[]) {
      if (!disposed) {
        scan(this);
        if (paused) applyAll();
      }
      return original.apply(this, args);
    };
  });

  wrap(RTCRtpSender.prototype, 'replaceTrack', (original) => {
    return function (this: RTCRtpSender, next: MediaStreamTrack | null) {
      const pc = senders.get(this)?.pc ?? owner.get(this);
      if (disposed || !pc) {
        if (!disposed && next) {
          if (isDisplay(next)) adopt(next);
          markSent(next);
        }
        // unknown connection: nothing to restore it from later, so only block
        return original.call(this, paused && next && shares.has(next) ? null : next);
      }
      const entry = register(pc, this, next);
      if (entry.track !== next) thaw(entry);
      entry.track = next;
      const result = apply(this, entry);
      // a share arriving late also claims the audio attached before it
      if (paused) applyAll();
      return result;
    };
  });

  if (typeof MediaDevices !== 'undefined') {
    for (const name of ['getDisplayMedia', 'getUserMedia'] as const) {
      // another plugin's override on the instance would hide a prototype patch
      const targets = [MediaDevices.prototype, navigator.mediaDevices].filter((t, i) => !i || Object.hasOwn(t, name));
      for (const target of targets) {
        wrap(target, name, (original) => {
          return async function (this: MediaDevices, constraints?: unknown) {
            const stream: MediaStream = await original.call(this, constraints);
            // Electron's source-id capture goes through getUserMedia
            if (name === 'getDisplayMedia' || JSON.stringify(constraints)?.includes('chromeMediaSource')) {
              const capture: Capture = { sent: false };
              for (const t of stream.getTracks()) adopt(t, capture);
            }
            return stream;
          };
        });
      }
    }
  }

  wrap(MediaStreamTrack.prototype, 'clone', (original) => {
    return function (this: MediaStreamTrack) {
      const copy: MediaStreamTrack = original.call(this);
      const share = shares.get(this);
      if (share) {
        setEnabled(copy, share.wanted);
        adopt(copy, share.capture);
      }
      return copy;
    };
  });

  // cloning a stream copies its tracks without calling their clone()
  wrap(MediaStream.prototype, 'clone', () => {
    return function (this: MediaStream) {
      return new MediaStream(this.getTracks().map((t) => t.clone()));
    };
  });

  const live = () => [...shares].filter(([t, share]) => share.capture.sent && t.readyState === 'live').map(([t]) => t);

  function resume() {
    if (!paused) return;
    paused = false;
    for (const [t, share] of shares) {
      share.still = undefined;
      setEnabled(t, share.wanted);
    }
    applyAll();
    onChange();
  }

  return {
    get paused() {
      return paused;
    },
    // false when there is no screen share to pause
    pause(): boolean {
      prune();
      if (!live().some((t) => t.kind === 'video')) return false;
      paused = true;
      // the frames are taken here, before anything is disabled or awaited
      try {
        for (const [t, share] of shares) if (share.video) share.still = snapshot(share, t, badge());
        applyAll();
      } finally {
        for (const [t, share] of shares) if (share.capture.sent) setEnabled(t, false);
        onChange();
      }
      return true;
    },
    resume,
    // after Stop Sharing: the pause ends only once nothing is being captured
    clearIfStopped() {
      if (paused && !live().length) resume();
    },
    dispose() {
      // turning the plugin off mid-pause must not put the screen back on air
      if (paused) {
        for (const t of live()) {
          t.stop();
          // stop() is silent, and Slack's media SDK ends the share on this event
          t.dispatchEvent(new Event('ended'));
        }
      }
      resume();
      for (const t of shares.keys()) forget(t);
      disposed = true;
      for (const restore of restores.toReversed()) restore();
      senders.clear();
    },
  };
}
